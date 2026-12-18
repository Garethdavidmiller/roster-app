// @ts-check
/**
 * trains-question.js — PURE: the line typed into Find a train, read. "Aylesbury, after 17:15" becomes a station,
 * a direction, a time and what the time means (`parseQuestion`); `questionText` writes one back for a station chip,
 * and `findStation` finds the station the words name. Finding the trains that answer it is trains-journey.js.
 *
 * NOTHING HERE IS A SECOND COPY: the time is `parseTypedTime` (trains-change.js) and the place `matchStations`
 * (trains-stations.js). This module only splits the line.
 *
 * FIVE QUESTIONS (`parseQuestion`): "after 17:15" (leaving Marylebone then or later), "by 17:15" (last to GET
 * THERE by, `by`), "leaving by 17:15" (last to LEAVE by, `leaveBy`), "arriving after 17:15" (first to GET THERE
 * then or later, `arriveAfter`), "from Aylesbury, after 17:15" (coming BACK, `dir: 'in'`) — and "first train"
 * or "last train" with no time, the day's first or last. An unexplained time is read the first way, a bare "before"
 * the second, and the answer says so (trains-render-journey.js → `renderJourney`). Where two readings may give
 * different trains the question is UNCLEAR (`Question.unclear`) and the page asks which.
 *
 * A DAY OR A DATE: "tomorrow", a weekday, and (owner, 15 Dec 2026) a date — "26 Dec", "26/12", "Boxing Day" — are that date's
 * question (`Question.day`); a time the part of the day said disagrees with ("tonight 08:00") is asked (`Question.clash`).
 *
 * Every question the box has been asked is in test/trains-questions.mjs, and test/trains-questions-generated.test.mjs
 * writes thousands more; a changed reading fails one of them, naming the question.
 */

import { parseTypedTime } from './trains-change.js';
import { matchStations, townStations, nameWords } from './trains-station-search.js';
import { DAY_NAMES_FULL } from './date-format.js';
import { dayDate } from './trains-journey.js';


/**
 * ── THE WORDS THE BOX READS: one row a word, every job it does (`parseQuestion`) ── Every word JOINS a place
 * to a time and is dropped where it opens or closes the place, never inside it ("Harrow-on-the-Hill",
 * "Chalfont & Latimer"). Read first, for its row's jobs:
 *   origin  opening a place, the train comes FROM it: "from Aylesbury", "leaving Aylesbury";
 *   into    before Marylebone or London, the train GOES there: "to Marylebone", "arriving Marylebone", "in London";
 *   after   straight before a time, the train LEAVES at it or later: "after 17:15", "from 08:00", "leaving 17:15";
 *   arrive  the time is when the train must GET THERE by: "arriving 17:15", "arr 17:15";
 *   due     STRAIGHT before the time only, the same: "Aylesbury for 17:15" — but "for the 17:15" names a train;
 *   limit   a deadline: "by", "before", "until", "till", "latest", "no later than". A `leave`/`arrive` word before it
 *           says which; with neither, "by" is arriving by and "before"/"until"/"till" offer both (`EITHER`);
 *   leave   the train LEAVES: "departing before 17:15" is a deadline to leave by;
 *   get     with "to"/"into"/"in" after it, an arrival in two words ("get to London"), as "be in"/"be at";
 *   onwards after a time, the time the train leaves at or after: "17:15 onwards";
 *   latest  after a time, the time it must get there by: "17:15 latest", "17:15 at the latest".
 * A word with no job is a joiner only ("need to be in", "heading to"). A new word is a new row;
 * test/trains-questions.mjs holds every question the box has been asked and fails, naming the question, on a
 * changed reading.
 * @type {ReadonlyMap<string, ReadonlySet<string>>}
 */
const WORDS = new Map(Object.entries({
    from: 'origin after', frm: 'origin after', ex: 'origin after',
    leaving: 'origin after leave', leave: 'origin after leave', leaves: 'origin after leave',
    departing: 'origin after leave', depart: 'origin after leave', departs: 'origin after leave',
    // "dep 17:15" as a timetable prints it, as "arr 17:15" is read (owner, 15 Dec 2026: "dep" was said not to be read).
    dep: 'origin after leave', dept: 'origin after leave',
    after: 'after',
    arrive: 'arrive into', arrives: 'arrive into', arriving: 'arrive into', reach: 'arrive into', reaching: 'arrive into',
    arr: 'arrive into', arrival: 'arrive',
    by: 'limit', before: 'limit', until: 'limit', till: 'limit', latest: 'limit latest',
    to: 'into', into: 'into', towards: 'into', for: 'into due', in: 'into',
    get: 'get', gets: 'get', getting: 'get',
    onwards: 'onwards', onward: 'onwards', later: 'onwards', earlier: 'latest', or: '',
    morning: '', afternoon: '', evening: '', night: '', this: '',
    // Not "first": read with "train" or at the line's edge (`ORDER`), it is never a joiner — dropped as one, "first to Oxford"
    // was the next train from now (Trains audit, 15 Dec 2026). Anywhere else the answer says it was not read (`findStation`).
    at: '', around: '', about: '', next: '', train: '', trains: '', the: '', and: '', then: '', please: '',
    there: '', be: '', coming: '', going: '', back: '',
    need: '', needs: '', want: '', wants: '', would: '', like: '', can: '', customer: '', customers: '', passenger: '',
    passengers: '', someone: '', i: '', we: '', they: '', he: '', she: '', you: '', heading: '', head: '', headed: '',
    go: '', goes: '', travel: '', travelling: '', catch: '', return: '', returning: '',
}).map(([w, jobs]) => [w, new Set(jobs.split(' '))]));
/** Whether word `w` (lower case) does `job` (the table above). @param {string} w @param {string} job */
const is = (w, job) => !!WORDS.get(w)?.has(job);
/** Whether word `w` (lower case) only joins: a word with no job ("the", "please", "need"). @param {string} w */
const joiner = (w) => is(w, '');
/** The words that say the day's first or last train (`parseQuestion`), never a joiner: where not read, the answer says so. */
const ORDER = /^(?:first|1st|earliest|last|latest|final)$/i;
/** Whether word `w` says what a time is: when the train leaves, when it gets there, or a deadline. @param {string} w */
const timeWord = (w) => is(w, 'after') || is(w, 'arrive') || is(w, 'limit');
/** The deadline words that, alone, may mean leaving by or arriving by — so the answer offers both (`either`). */
const EITHER = new Set(['before', 'until', 'till']);
/** Whether `a b` is "get to", "get into", "get in", "be in" or "be at" — an arrival said in two words. @param {string} a @param {string} b */
const getsTo = (a, b) => (is(a, 'get') && (b === 'to' || b === 'into' || b === 'in')) || (a === 'be' && (b === 'in' || b === 'at'));
/** Whether a run of words holds an arrival said in two words (`getsTo`). @param {readonly string[]} words */
const saysGetTo = (words) => words.some((w, i) => getsTo(w, words[i + 1] ?? ''));
/** Whether a run of words says "be in" or "be at": to be THERE at a time, so arriving by it. @param {readonly string[]} words */
const saysBeIn = (words) => words.some((w, i) => w === 'be' && ['in', 'at'].includes(words[i + 1] ?? ''));
/**
 * A lookup table with no inherited keys: every word typed is looked up in one, and on a plain object "constructor" or
 * "__proto__" found `Object.prototype`'s ("Oxford constructor" read a day that was the `Object` function; Trains audit,
 * 15 Dec 2026). @template T @param {Record<string, T>} entries @returns {Readonly<Record<string, T>>}
 */
const table = (entries) => Object.freeze(Object.assign(/** @type {Record<string, T>} */ (Object.create(null)), entries));
/** The part of the day each word says, for a 12-hour time (`readTime`). @type {Readonly<Record<string, 'am'|'pm'|'night'>>} */
const HALF_WORDS = table(/** @type {Record<string, 'am'|'pm'|'night'>} */ ({ morning: 'am', afternoon: 'pm', evening: 'pm', night: 'night' }));
/** The London end, by name: "Marylebone", "London Marylebone", "London", "MYB". */
const LONDON = new Set(['marylebone', 'myb', 'london']);

/** A token that is part of a time: it holds a digit, or it is the a.m./p.m. after one ("5.15 pm"). */
const HALF_DAY = /^[ap]\.?(?:m\.?)?$/i;

/** The times people say by name, alone or after a 12 ("12 noon"). @type {Readonly<Record<string, string>>} */
const NAMED_TIMES = table({ noon: '12:00', midday: '12:00', midnight: '00:00' });
/** A token's named time, or undefined. @param {string} t @returns {string|undefined} */
const namedTime = (t) => NAMED_TIMES[t.toLowerCase().replace(/[^a-z]/g, '')];

/**
 * ── A TIME SAID IN WORDS: "half five", "quarter past 5", "twenty to six", "five o'clock" ── Written as
 * figures ("5:30") before the line is read, so every rule reads it as "5:30" — a 12-hour time (`readTime`). A
 * word alone ("at five") is no time, nor "Quarter" alone (Jewellery Quarter). Minutes past/to an hour are
 * read here, and figures parted by any other word are no time ("ten past five" once read as 01:05).
 */
const HOUR_WORDS = table({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 });
/** The minutes said before "past" or "to": a figure, or five, ten, twenty and twenty-five in words. */
const MINUTE_WORDS = table({ five: 5, ten: 10, twenty: 20, twentyfive: 25 });
/** Numbers said in words, for the minutes after an hour. */
const UNITS = table({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 });
const TEENS = table({ ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 });
const TENS = table({ twenty: 20, thirty: 30, forty: 40, fifty: 50 });
const UNIT = Object.keys(UNITS).join('|');
/**
 * The minutes said after an hour in words, ANY minute (the Trains page check, 2 Dec 2026): "six twenty", "five fifty-five",
 * "eleven twenty three", "nine o five", "six oh seven", "seven nineteen" — on fives only, "twenty three pm" lost its "three
 * pm" and the half of the day with it.
 */
const SAID_MINUTE = `(?:o|oh)[\\s-]?(?:${UNIT})|(?:${Object.keys(TENS).join('|')})(?:[\\s-]?(?:${UNIT}))?|${Object.keys(TEENS).join('|')}`;
/** The minutes those words say. @param {string} said */
const saidMinutes = (said) => said.toLowerCase().split(/[\s-]+/).filter(w => w !== 'o' && w !== 'oh')
    .reduce((m, w) => m + (TENS[w] ?? TEENS[w] ?? UNITS[w] ?? 0), 0);
// Midnight and noon count as twelve when said with "to", "past" or "half" — "five to midnight" was read as midnight itself,
// with "five" left over, and the 23:57 skipped (Trains audit, 4 Dec 2026). Which half of the day they mean is said for
// them (`spokenTime`).
const HOUR = `(?<h>\\d{1,2}|${Object.keys(HOUR_WORDS).join('|')}|midnight|noon|midday)`;
const WORD_HOUR = `(?<h>${Object.keys(HOUR_WORDS).join('|')})`;
// The hour ends there — a full stop too ("half five.") — or runs into its a.m./p.m. A closing bracket or quote ends it too:
// "(six forty five)" was 18:40 with "five" left over, and "(half nine)" no time at all (generated questions, 3 Dec 2026).
const ENDS = '(?=$|[\\s,;!?)\\]"”\'’]|\\.(?!\\d)|[ap]\\.?m\\b)';
/**
 * Each spoken form: its pattern (hour as `h`) and the hour and minutes it means, or null ("40 past 5"). Minute -1 is the
 * hour alone, a.m./p.m. still to read. `before` is the line before the words, for a form read only in some places.
 * @type {ReadonlyArray<[RegExp, (h: number, g: Record<string, string|undefined>, before: string) => [number, number]|null]>}
 */
const SPOKEN = [
    // "TO" never after "from" or "between": "from 9 to noon" is a span, read as 11:51 (4 Dec 2026), and is asked for again —
    // and "from ten to six" with it (owner, 15 Dec 2026). "PAST" can never be a span, so "from twenty past five" is 17:20: refused
    // with the span, it was said not to be read while "from quarter past five" was (Trains audit, 15 Dec 2026).
    [new RegExp(`(?<![:.\\d])\\b(?<m>\\d{1,2}|five|ten|twenty(?:[\\s-]?five)?)\\s+(?:minutes?\\s+)?(?<way>past|to)\\s+${HOUR}${ENDS}`, 'i'), (h, g, before) => {
        const m = MINUTE_WORDS[(g.m ?? '').toLowerCase().replace(/[\s-]/g, '')] ?? Number(g.m);
        if (!(m >= 1 && m <= 30)) return null;
        if (/^past$/i.test(g.way ?? '')) return [h, m];
        return m === 30 || /\b(?:from|between)\s+$/i.test(before) ? null : [h === 1 ? 12 : h - 1, 60 - m];
    }],
    [new RegExp(`\\bhalf\\s+(?:past\\s+)?${HOUR}${ENDS}`, 'i'), (h) => [h, 30]],
    [new RegExp(`\\bquarter\\s+past\\s+${HOUR}${ENDS}`, 'i'), (h) => [h, 15]],
    [new RegExp(`\\bquarter\\s+to\\s+${HOUR}${ENDS}`, 'i'), (h) => [h === 1 ? 12 : h - 1, 45]],
    [new RegExp(`\\b${HOUR}\\s*o['’]?\\s?clock\\b`, 'i'), (h) => [h, 0]],
    // Split as people type them — "forty five", "forty-five", "o five" — the longer first, or "six forty five" read as 18:40.
    [new RegExp(`\\b${WORD_HOUR}\\s+(?<m>${SAID_MINUTE})${ENDS}`, 'i'), (h, g) => [h, saidMinutes(g.m ?? '')]],
    [new RegExp(`\\b${WORD_HOUR}(?=\\s*[ap]\\.?m\\b)`, 'i'), (h) => [h, -1]],   // "five pm"
];
/**
 * The line with its first spoken time written as figures, and the words replaced.
 * @param {string} text @returns {{ text: string, said: string, as: string, flipped: boolean }}  said — the words, '' when none;
 *   as — the figures; flipped — the a.m./p.m. after them was turned to the other (`said` then ends with it AS TYPED)
 */
function spokenTime(text) {
    for (const [re, hm] of SPOKEN) {
        // The first place in the line the form reads as a time: one it refuses there (`before`) leaves the rest to look in.
        const hit = [...text.matchAll(new RegExp(re.source, 'gi'))].map((m) => {
            const g = m.groups ?? {};
            const named = /^(?:midnight|noon|midday)$/i.test(g.h ?? '') ? (g.h ?? '').toLowerCase() : '';
            const h = named ? 12 : HOUR_WORDS[(g.h ?? '').toLowerCase()] ?? Number(g.h);
            return { m, named, h, read: h >= 1 && h <= 12 ? hm(h, g, text.slice(0, m.index)) : null };
        }).find(x => x.read);
        if (!hit?.read) continue;
        const { m, named, h, read: [hh, mm] } = hit;
        // Midnight's eleven is the evening's and its twelve the small hours'; noon's the other way round.
        const namedHalf = named ? ((named === 'midnight') === (hh === 11) ? ' pm' : ' am') : '';
        const as = (mm < 0 ? String(hh) : `${hh}:${String(mm).padStart(2, '0')}`) + namedHalf;
        // "Quarter to twelve pm" is 11:45 a.m.: counting back from twelve crosses noon (or midnight), so the a.m./p.m. said
        // after it is the other one ("quarter to twelve pm" was 23:45).
        // The words said back keep the half AS TYPED: written back with the turned one, a station chip read it a second time,
        // and "quarter to twelve pm" became 23:45 (external review, 3 Dec 2026).
        const at = /** @type {number} */ (m.index) + m[0].length;
        const half = h === 12 && hh === 11 ? /^\s*([ap])(\.?\s*m\b\.?)/i.exec(text.slice(at)) : null;
        const after = half ? text.slice(at).replace(/^(\s*)([ap])/i, (_, sp, c) => sp + (c.toLowerCase() === 'a' ? 'p' : 'a')) : text.slice(at);
        return { text: `${text.slice(0, m.index)} ${as} ${after}`, said: half ? `${m[0].trim()} ${half[1]}${half[2]}` : m[0].trim(), as, flipped: !!half };
    }
    return { text, said: '', as: '', flipped: false };
}

/**
 * ── A DAY NAMED: "tomorrow", "on Saturday", "next Tuesday", "today", "tonight" ── Read and taken out of the
 * place, so the answer comes from that day's trains (trains-journey.js → `dayDate`, counted on the calendar as `dayWord`);
 * a date the books do not cover says so (`journey` → `beyond`).
 */
/** The weekday names, Sunday first, as `Date.getDay` counts them (date-format.js's, in lower case). */
const WEEKDAY_NAMES = DAY_NAMES_FULL.map(d => d.toLowerCase());
/** Each word that names a day, and the day it names: also what trains-render-journey.js's `DAY_WORDS` is built from. */
export const NAMED_DAYS = table(/** @type {Record<string, string>} */ ({ today: 'today', tonight: 'tonight', tomorrow: 'tomorrow',
    tmrw: 'tomorrow', tmr: 'tomorrow', ...Object.fromEntries(WEEKDAY_NAMES.flatMap(d => [[d, d], [`${d}s`, d], [d.slice(0, 3), d]])),
    tue: 'tuesday', tues: 'tuesday', weds: 'wednesday', thur: 'thursday', thurs: 'thursday',
    // The ways it is mistyped (external review, 2 Dec 2026): read, never answered for today.
    tommorow: 'tomorrow', tomorow: 'tomorrow', tommorrow: 'tomorrow', tomoz: 'tomorrow', tonite: 'tonight' }));

/**
 * ── A DATE TYPED: "26 December", "26 Dec", "Dec 26", "26/12", "Boxing Day" ── READ WITHIN THE BOOKS (owner, 15 Dec 2026):
 * a date is the natural way to ask over Christmas and New Year, so a day and month — and Christmas Eve, Christmas Day,
 * Boxing Day, New Year's Eve and New Year's Day by name — are that date's question (`Question.day`, 'MM-DD', or
 * 'YYYY-MM-DD' with a year typed; dated by trains-journey.js → `dayDate`, the next time it comes round). The answer says
 * the date it read (trains-render-journey.js → `renderJourney`, `dayAsked`), and a date past the books' last day says so
 * (`journey` → `beyond`), never another date's trains. Before 15 December 2026 no date was read (the Tips panel), and its
 * figures were read as part of the TIME: "Aylesbury 17:00 on 24 December" was told to "Type a time like 17:15", and
 * "Aylesbury 13 Dec" to "add the minutes: 13:00" (4 Dec 2026) — so a date is taken out first, and the time typed with it
 * is read as if it were not there.
 * STILL NOT READ, AND SAID (`Question.dateText`, `Question.unread`; trains-render-journey.js → `DAY_WORDS`, `unreadNote`):
 * an ordinal alone ("the 26th": which month?), two dates, a day the month does not have ("30/2"), a date with a year that
 * has already gone, and a date with "today", "tonight", "tomorrow" or a weekday it is not.
 * A year after a month's name is the date's ("24 December 2026"), never a time. "1st train" is not a date.
 */
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
/** The month a month's name opens with, 1–12, by its first three letters. */
const MONTH_OF = table({ jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 });
/** The words that lead a date in, taken with it: "on 24 December", "for the 26th". */
const DATE_LEAD = '(?:\\b(?:on|for)\\s+)?(?:\\bthe\\s+)?';
/** A day of the month: never the minutes of a time ("17:05 dec") or a figure inside another. */
const MONTH_DAY = '(?<![\\d:./])(?<d>\\d{1,2})';
/** A year after the month's name, said with the date: 2026 to 2039 only. Any other "20xx" is a time, typed the way the box
 *  teaches "1715" for 17:15: "Aylesbury 24 Dec 2015" lost its 20:15 (5 Dec 2026). From 2026 to 2039, after a date, the year. */
const DATE_YEAR = '(?:,?\\s+(?<y>(?:20)?(?:2[6-9]|3\\d))(?!\\d|[:.]\\d))?';
/** The days of Christmas and New Year said by name, and the month and day each is. */
const FESTIVE = table({ 'christmas eve': [12, 24], 'xmas eve': [12, 24], 'christmas day': [12, 25], 'xmas day': [12, 25],
    'boxing day': [12, 26], 'new years eve': [12, 31], 'new years day': [1, 1] });
/** Each way a date is typed; its day is `d`, its month `m` (a figure) or `mn` (a name), its year `y`, and a day named `f`. */
const DATE_FORMS = [
    `${DATE_LEAD}${MONTH_DAY}(?:st|nd|rd|th)?(?:\\s+of)?\\s+(?<mn>${MONTH})\\b\\.?${DATE_YEAR}`,
    `${DATE_LEAD}\\b(?<mn>${MONTH})\\b\\.?\\s+(?:the\\s+)?(?<d>\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:[:.]\\d|[ap]\\.?m\\b))${DATE_YEAR}`,
    `${DATE_LEAD}(?<![\\d:./])(?<d>\\d{1,2})\\/(?<m>\\d{1,2})(?:\\/(?<y>\\d{4}|\\d{2}))?(?![\\d/])`,
    // With dots or dashes only when a year follows: "24.12" alone is typed as a time is ("5.15"), and "9-5" is no date.
    `${DATE_LEAD}(?<![\\d:./-])(?<d>\\d{1,2})\\.(?<m>\\d{1,2})\\.(?<y>\\d{4}|\\d{2})(?![\\d.])`,
    `${DATE_LEAD}(?<![\\d:./-])(?<d>\\d{1,2})-(?<m>\\d{1,2})-(?<y>\\d{4}|\\d{2})(?![\\d-])`,
    `${DATE_LEAD}${MONTH_DAY}(?:st|nd|rd|th)\\b(?!\\s+(?:trains?|services?)\\b)`,
    `${DATE_LEAD}\\b(?<f>(?:christmas|xmas)\\s+(?:eve|day)|boxing\\s+day|new\\s+year(?:['’]?s)?\\s+(?:eve|day))\\b${DATE_YEAR}`,
];
/** A date typed, anywhere in a line: what trains-render-journey.js's `DAY_WORDS` takes as naming a day. */
export const DATE_TYPED = new RegExp(DATE_FORMS.map(f => f.replace(/\(\?<[a-z]+>/g, '(')).join('|'), 'i');
/**
 * @typedef {object} DateTyped
 * @property {string} whole  as typed
 * @property {number} d      the day of the month
 * @property {number|null} m  the month, 1–12; null for an ordinal alone ("the 26th")
 * @property {number|null} y  the year typed, in full; null for none
 */
/**
 * The line with every date typed taken out, and the dates, as typed and as figures. A day past 31, or a month past 12, is
 * no date; a day the month does not have ("30/2") is a date, never read (`dateDay`).
 * @param {string} text @returns {{ text: string, dates: DateTyped[] }}
 */
function takeDates(text) {
    /** @type {DateTyped[]} */
    const dates = [];
    const rest = DATE_FORMS.reduce((line, form) => line.replace(new RegExp(form, 'gi'), (whole, ...args) => {
        const g = /** @type {Record<string, string|undefined>} */ (args[args.length - 1]);
        const festive = g.f ? FESTIVE[g.f.toLowerCase().replace(/['’]/g, '').replace(/\s+/g, ' ')] : undefined;
        const d = festive ? festive[1] : Number(g.d);
        const m = festive ? festive[0] : g.mn ? MONTH_OF[g.mn.slice(0, 3).toLowerCase()] : g.m === undefined ? null : Number(g.m);
        const ok = d >= 1 && d <= 31 && (m === null || (m >= 1 && m <= 12));
        if (ok) dates.push({ whole: whole.trim(), d, m, y: g.y ? Number(g.y.length === 2 ? `20${g.y}` : g.y) : null });
        return ok ? ' ' : whole;
    }), text);
    return { text: rest, dates };
}
/**
 * The day a date typed names (`Question.day`): 'MM-DD', or 'YYYY-MM-DD' with a year — or '' when it is not read: no month,
 * a day the month does not have, or (with a clock) a year typed that has gone.
 * @param {DateTyped} t @param {Date|null} now
 */
function dateDay(t, now) {
    if (t.m === null) return '';
    const real = new Date(Date.UTC(t.y ?? 2028, t.m - 1, t.d));   // 2028, a leap year: "29 Feb" is a date with no year typed
    if (real.getUTCMonth() !== t.m - 1) return '';
    const md = `${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`;
    if (t.y === null) return md;
    const today = now ? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` : '';
    return `${t.y}-${md}` < today ? '' : `${t.y}-${md}`;
}

/**
 * ── A 12-HOUR TIME IS THE NEXT ONE TO COME (owner, 30 Nov 2026) ── A time 1:00–7:59 typed with no a.m./p.m.
 * and no leading zero ("5.15", "half five") is the next time it comes round within twelve hours (at 14:00
 * "5.15" is 17:15), and the answer says which it took (`renderJourney`, `readAs`). Only for a station's
 * journey, and only today's.
 * NOT FROM 8:00 TO 12:59: those are the commuter's morning in every recorded question
 * (test/trains-questions.mjs). Words are still said back, and "tonight" makes 5:00–12:59 evening, whatever the clock
says ("7:30 tonight" asked at 19:40 is 19:30, never tomorrow's 07:30); 1:00–4:59 tonight is after midnight. "05:15", "17:15"
 * and "5.15pm" are exact.
 * @param {string} time  the time as read exactly, 'HH:MM'
 * @param {''|'figures'|'words'} twelve  how it was typed on a 12-hour clock with no a.m. or p.m. ("5.15", "half five"); '' otherwise
 * @param {string} day    `Question.day`
 * THE PART OF THE DAY SAID decides it before the clock (`half`; external review, 2 Dec 2026): "morning" is a.m.,
 * "afternoon" and "evening" p.m., and "night" as "tonight" — 5:00–12:59 evening, 1:00–4:59 after midnight. With a
 * station or a time alone alike: the clock is not needed.
 * @param {Date|null} now  null: no clock, so the exact reading
 * @param {''|'am'|'pm'|'night'} [half]  the part of the day said: "morning", "afternoon"/"evening", "night"/"tonight"
 * @returns {{ time: string, clock: boolean, said: boolean }}  clock — the clock chooses it; said — the answer says how it was read
 */
function readTime(time, twelve, day, now, half = '') {
    const h = Number(time.slice(0, 2)), m = Number(time.slice(3));
    const hhmm = (/** @type {number} */ t) => `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    if (!twelve || h < 1 || h > 12) return { time, clock: false, said: false };
    const night = half === 'night' || day === 'tonight';
    if (half === 'am') return { time: hhmm((h % 12) * 60), clock: false, said: true };
    if (half === 'pm') return { time: hhmm((h % 12 + 12) * 60), clock: false, said: true };
    if (night && h >= 5) return { time: hhmm(((h + 12) % 24) * 60), clock: false, said: true };
    if (night) return { time, clock: false, said: true };   // 1:00–4:59 tonight: after midnight, never the afternoon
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
 * @property {'after'|'arriveAfter'|'by'|'leaveBy'|'guess'|''} cue  what the time is: 'after' — the train leaves then or later, as typed;
 *   'arriveAfter' — it GETS THERE then or later ("arriving after 17:15"); 'by' — it must get there by then; 'leaveBy' — it must
 *   leave by then; 'guess' — no word said which, so it is read as
 *   'after' and the answer says so; '' — no time
 * @property {''|'before'|'until'|'till'} either  the deadline word, when it stood alone: "Aylesbury before 17:15" may mean
 *   leaving by 17:15 or arriving by it, so it is read as arriving (`cue: 'by'`) and the answer offers both; '' otherwise
 * @property {''|'firstOrBy'|'leaveOrArrive'|'leaveOrBy'} unclear  a question with two readings that may give different trains:
 *   the page ASKS which (trains-cards.js), never picks one (owner, 4 Dec 2026) — 'firstOrBy': "first train to Aylesbury by
 *   9am", the day's first or the last there by 09:00; 'leaveOrArrive': "get to Aylesbury from 5pm", leaving from 17:00 or
 *   arriving from it; 'leaveOrBy': "get to Aylesbury from London 5pm", leaving London from 17:00 or there by it — and
 *   "Princes Risborough 7.05am arriving London", the 07:05 from there or there by 07:05 (owner, 15 Dec 2026).
 *   `cue` stays the reading the box would otherwise take; '' when the question is clear
 * @property {boolean} last      "last train to Aylesbury": the day's last train, the way asked (never with a deadline,
 *   whose answer is already the last that makes it); with "arriving after", the last trains to get there after it
 * @property {boolean} first     "first train to Aylesbury" (or "first to Aylesbury") with no time: the day's FIRST train, not the
 *   next from now (external review, 3 Dec 2026: "first" was dropped, and today's answer was the next train)
 * @property {string} day        the day named: 'today', 'tonight', 'tomorrow', a weekday ('saturday'), a date typed ('12-26', or
 *   '2026-12-26' with its year: `takeDates`), or '' (trains-journey.js → `dayDate`)
 * @property {string} dayText    the day's words as typed ("on Saturday", "Boxing Day"), '' when none
 * @property {string} readAs     a time the answer says how it read ("5.15", "half five"), as typed; '' otherwise (`readTime`)
 * @property {boolean} clock     the time is a 12-hour one read as the next to come from the clock (`readTime`): its date
 *   is the next one it comes round on, and its reading turns as the clock passes it
 * @property {''|'am'|'pm'|'night'} half  the part of the day said with the time ("evening", "Saturday night"): a night's
 *   small hours are that day's own night (trains-cards.js), never the evening before's
 * @property {string} halfText   the word that said it, as `questionText` writes it back; '' when none
 * @property {string} unread     a part of the day said with no time ("this evening"), or a date typed (`dateText`): not read,
 *   and the answer says so
 * @property {string} dateText   a date typed that is NOT read ("on the 26th", "30/2"), as typed, '' when none: never part of
 *   the time (`takeDates`); a date read is the `day`
 * @property {string} clash      the part of the day said ("tonight", "evening") when the time typed is not in it ("tonight
 *   08:00"): the time is then not read (`time` null), and the box asks which was meant (trains-render-journey.js →
 *   `timeHint`; owner, 15 Dec 2026); '' otherwise
 */



/** A token, lower-cased; nothing is ''. @param {string|undefined} t */
const lower = (t) => (t ?? '').toLowerCase();

/** Whether token `i` of `tokens` is part of a time: figures, a named time, or an a.m./p.m. after figures.
 *  @param {string[]} tokens @param {number} i */
const isTimeIn = (tokens, i) => /\d/.test(tokens[i] ?? '') || !!namedTime(tokens[i] ?? '') || (HALF_DAY.test(tokens[i] ?? '') && /\d/.test(tokens[i - 1] ?? ''));

/** Whether a token can be part of a place's name: no joining word, figure, named time or a.m./p.m.
 *  @param {string|undefined} t */
const placeWord = (t) => !!t && !WORDS.has(lower(t)) && !/\d/.test(t) && !namedTime(t) && !HALF_DAY.test(t);


/**
 * THE LONDON END — "to Marylebone", "London from Banbury", "Aylesbury London by 9am": which way it says the train goes, what it
 * says about arriving or leaving there, and the tokens with it taken out, so the place left is the other station. Only while
 * another station is left: "Marylebone" alone stays the place (trains-render-journey.js → `renderNoStation`). Lifted out of
 * `parseQuestion` whole (an outside audit of v29.65), reading what it read there.
 * @param {string[]} tokens
 * @returns {{ tokens: string[], london: 'to'|'from'|null, arriveLondon: boolean, leaveLondon: boolean,
 *   arriveWordLondon: boolean, beLondon: boolean, timeBeforeArrive: boolean }}
 */
function readLondonEnd(tokens) {
    const lc = lower;
    const isTime = (/** @type {number} */ i) => isTimeIn(tokens, i);
    const word = placeWord;
    let london = /** @type {'to'|'from'|null} */ (null);
    let arriveLondon = false;   // "arriving Marylebone", "get to London": the time is when the train gets there
    let leaveLondon = false;    // "leaving Marylebone": with a deadline word alone, the time is when the train leaves
    let arriveWordLondon = false;   // "arriving Marylebone" — said with an arriving WORD, not "get to London"
    let beLondon = false;           // "be in London": to be there at the time
    // "Princes Risborough 7.05am arriving London": a time BEFORE the arriving word may be when the train leaves the place, or
    // when it gets to London — unclear, and asked (owner, 15 Dec 2026: answered as there by 07:05, it could be the 07:05 from
    // Princes Risborough). "Princes Risborough arriving London 7.05am" says which.
    let timeBeforeArrive = false;
    const at = tokens.findIndex(t => LONDON.has(lc(t)));
    if (at >= 0) {
        const end = lc(tokens[at]) === 'london' && lc(tokens[at + 1]) === 'marylebone' ? at + 2 : at + 1;
        const before = lc(tokens[at - 1]);
        const gets = getsTo(lc(tokens[at - 2]), before);   // "get to London", "be in London", "be at Marylebone"
        // The first word after the London end that is not its time: "Marylebone 17:15 to Aylesbury", "Marylebone, after 17:15,
        // to Aylesbury" — the train goes OUT; "London Marylebone from Banbury" — it comes IN. A cue word with a time after it
        // is the time's ("Marylebone from 17:15 to Aylesbury" is a time, then where the train goes).
        /** The last token before `i` that is not part of a time. @param {number} i */
        const placeBefore = (i) => { let b = i - 1; while (b >= 0 && isTime(b)) b--; return b; };
        let k = end;
        while (k < tokens.length && (isTime(k) || ((timeWord(lc(tokens[k])) || lc(tokens[k]) === 'at') && isTime(k + 1)))) k++;
        const after = lc(tokens[k]);
        /** @type {['to'|'from', number]|null} */
        const span = is(before, 'into') || gets ? ['to', at - 1] : is(before, 'origin') ? ['from', at - 1]
            : after === 'to' ? ['from', at] : is(after, 'origin') ? ['to', at]
            // A place beside London with no word between, as a dash: "Aylesbury London by 9am" comes IN, "London Aylesbury"
            // goes OUT (external review, 2 Dec 2026).
            // A time between them is passed over: "Aylesbury 9am London" comes in, as "Aylesbury London 9am" does.
            : word(tokens[placeBefore(at)]) ? ['to', at] : word(tokens[k]) || (lc(tokens[k]) === 'the' && word(tokens[k + 1])) ? ['from', at] : null;
        const rest = span ? [...tokens.slice(0, span[1]), ...tokens.slice(end)] : tokens;
        // Only while another station is left: "Marylebone" alone, or "to Marylebone 17:15", stays the place, and the box
        // says it is where every train here starts or ends (trains-render-journey.js → `renderNoStation`).
        if (span && rest.some(t => !WORDS.has(lc(t)) && !/\d/.test(t) && !namedTime(t))) {
            london = span[0];
            arriveLondon = span[0] === 'to' && (is(before, 'arrive') || is(before, 'limit') || gets);
            arriveWordLondon = span[0] === 'to' && is(before, 'arrive');
            beLondon = span[0] === 'to' && lc(tokens[at - 2]) === 'be' && (before === 'in' || before === 'at');
            leaveLondon = span[0] === 'from' && is(before, 'leave');
            timeBeforeArrive = arriveWordLondon && tokens.slice(0, at - 1).some((_, i) => isTime(i));
            tokens = rest;
        }
    }
    return { tokens, london, arriveLondon, leaveLondon, arriveWordLondon, beLondon, timeBeforeArrive };
}



/**
 * THE TIME TYPED — read once, with the words either side of it: the time (`time`, null where it could not be read or clashes
 * with the part of the day said), its words said back (`timeText`), the place left either side (`sides`, `place`), the part
 * of the day (`half`), what was not read (`unread`) and a clash to ask about (`clash`). Lifted out of `parseQuestion` whole
 * (an outside audit of v29.65). It joins an hour and its minutes parted by a space ("5 10") in `tokens` itself, as the
 * later rules read that array.
 * @param {{ tokens: string[], spoken: ReturnType<typeof spokenTime>, day: string, dayWords: string, dateText: string,
 *   now: Date|null }} the
 */
function readTimeWords({ tokens, spoken, day, dayWords, dateText, now }) {
    const lc = lower;
    const isTime = (/** @type {number} */ i) => isTimeIn(tokens, i);
    // An hour and its minutes parted by a space, "5 10", are "5:10" — a 12-hour time like any other (`readTime`). Joined
    // whatever the figures: "25 30" is no time either way (`parseTypedTime`), so a range check here only changed the words
    // said back (Trains audit, 15 Dec 2026).
    const pair = tokens.findIndex((t, i) => /^\d{1,2}$/.test(t) && /^\d\d$/.test(tokens[i + 1] ?? ''));
    if (pair >= 0) tokens.splice(pair, 2, `${tokens[pair]}:${tokens[pair + 1]}`);
    // A count after its figures is part of them — "in 20 minutes", "2 hours" — so the words said back keep it, and it is a wait,
    // never the bare hour 20:00 (trains-render-journey.js → `timeHint`).
    const timeAt = tokens.map((_, i) => isTime(i) || (/^(?:min|mins|minutes?|hours?|hrs?)$/i.test(tokens[i]) && /^\d+$/.test(tokens[i - 1] ?? '')));
    const timeFigures = tokens.filter((_, i) => timeAt[i]);
    // A time is one run of tokens: figures parted by other words ("10 something 5") are no time, never joined into one.
    const parted = timeAt.slice(timeAt.indexOf(true), timeAt.lastIndexOf(true) + 1).includes(false);
    // A time said in words is said back as typed: "half five", not the "5:30" it was read as.
    // A half turned in reading ("quarter to twelve pm" read as 11:45 am) is said back as typed, its turned token dropped.
    const firstTime = timeAt.indexOf(true), lastTime = timeAt.lastIndexOf(true);
    // Figures parted by other words are said back with them: "10 then 5" written as "10 5" read as 13:05 through a chip.
    const timeText = parted ? tokens.slice(firstTime, lastTime + 1).join(' ')
        : timeFigures.filter((t, i) => !(spoken.flipped && timeFigures[i - 1] === spoken.as && HALF_DAY.test(t)))
            .map(t => spoken.said && t === spoken.as ? spoken.said : t).join(' ');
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
    const typedTime = parted ? null : named ? (!figures || /^12(?:[:.]?00)?$/.test(figures) ? named : null) : timeText ? parseTypedTime(timeFigures.join(' ')) : null;
    // A BARE HOUR (owner, 15 Dec 2026): 13 to 23 can only be that hour ("Oxford 21" is 21:00), and 1 to 12 with the part of the
    // day said ("Oxford 9 tonight", "7 in the evening") is read as that part's — each said back as read (`readAs`). Any
    // other bare hour is still no time, and the answer says how to write one (trains-render-journey.js → `timeHint`).
    const partWord = tokens.map(lc).find(w => HALF_WORDS[w]);
    const hour = typedTime || named || parted || !/^\d{1,2}$/.test(figures) ? -1 : Number(figures);
    const exact = typedTime ?? (hour >= 13 && hour <= 23 ? `${hour}:00`
        : hour >= 1 && hour <= 12 && (partWord || day === 'tonight') ? `${String(hour).padStart(2, '0')}:00` : null);
    // On a 12-hour clock with no a.m. or p.m.: "5.15", "half five" — read as the next to come, for a journey (`readTime`).
    const bare = figures.replace(/\s+/g, '');
    const twelve = named || !exact || /[ap]/i.test(bare) || hour > 12 ? '' : spoken.said ? 'words' : hour > 0 || /^(?:[1-9]|1[0-2])[:.]?\d\d$/.test(bare) ? 'figures' : '';
    // The part of the day said ("evening", "in the morning", "Saturday night"): read with a station or without (`readTime`).
    // With no time typed it is not read, and the answer says so (`unread`), as it said before these words were read.
    const halfSaid = exact ? partWord : undefined;
    const half = /** @type {Question['half']} */ (halfSaid ? HALF_WORDS[halfSaid] : '');
    const loose = exact ? -1 : tokens.findIndex(t => HALF_WORDS[lc(t)]);
    const unread = [dateText, loose < 0 ? '' : tokens.slice(lc(tokens[loose - 1]) === 'this' ? loose - 1 : loose, loose + 1).join(' ')]
        .filter(Boolean).join(' ');
    const read = exact && (place || half || day === 'tonight') ? readTime(exact, twelve, day, place ? now : null, half) : { time: exact, clock: false, said: false };
    // A TIME THE PART OF THE DAY SAID DISAGREES WITH (owner, 15 Dec 2026): "Oxford tonight 08:00" was answered for 08:00 today
    // with no word of it. A time typed exactly — on the 24-hour clock, or with a.m. or p.m. — that is not in the part said is
    // not read, and the box asks which was meant (`clash`; trains-render-journey.js → `timeHint`). "Tonight" and "night" are
    // from 17:00 to 04:59, "afternoon" and "evening" from 12:00, "morning" before 12:00. A 12-hour time is read INTO the part
    // said (`readTime`), so it never disagrees.
    const part = day === 'tonight' ? 'night' : half;
    const h24 = exact ? Number(read.time?.slice(0, 2)) : -1;
    const fits = part === 'night' ? h24 >= 17 || h24 < 5 : part === 'pm' ? h24 >= 12 : part === 'am' ? h24 < 12 : true;
    const clash = exact && !twelve && !fits ? (day === 'tonight' ? dayWords : halfSaid ?? '') : '';
    const time = clash ? null : read.time;
    return { sides, place, timeText, time, read, hour, half, halfSaid, unread, clash };
}


/**
 * WHICH WAY — 'in' to Marylebone or 'out' from it — with the words that open the place (`lead`) and the place's own words
 * (`inner`), which the cue rules read too. Lifted out of `parseQuestion` whole (an outside audit of v29.65).
 * @param {{ tokens: string[], sides: Array<{ lead: string[], place: string[] }>, london: 'to'|'from'|null }} the
 * @returns {{ inner: string[], lead: string[], dir: 'in'|'out' }}
 */
function readDirection({ tokens, sides, london }) {
    const lc = lower;
    // Which way: a place opened by "from" is where the train comes from, as is one with "to Marylebone" after it. Unread words
    // can come first ("what time is the next train from Chorleywood"): the joining words between them and the station open the
    // place as at the start of the line — "from" was dropped, and the train went OUT (3 Dec 2026). Only a run with "train" in
    // it and words after it: "train to Aylesbury from here", "Aylesbury coming back for the football" turned round (4 Dec).
    const inner = sides.find(s => s.place.length)?.place.map(lc) ?? [];
    const runAt = inner.findIndex((w, i) => i > 0 && WORDS.has(w) && !WORDS.has(inner[i - 1]));
    let runEnd = runAt;
    while (runEnd >= 0 && runEnd < inner.length && WORDS.has(inner[runEnd])) runEnd++;
    const run = runAt > 0 && runEnd < inner.length && inner.slice(runAt, runEnd).some(w => /^(?:train|trains|service)$/.test(w))
        ? inner.slice(runAt, runEnd) : [];
    const lead = [...sides.find(s => s.place.length)?.lead ?? [], ...run.some(w => is(w, 'origin') || is(w, 'into')) ? run : []];
    // "Aylesbury coming back", "back from…", "returning": a train TO London — unless a London end or "to" before the place
    // says the way ("going back to Aylesbury" goes out). "Back" was a joiner, and the answer was a train going out.
    // "Aylesbury and back" is a return trip, which starts by going OUT (Trains audit, 4 Dec 2026: answered as coming back), and
    // so is "back home to Banbury", "get back to Oxford": a "to" straight after it (past "home" or "up") says where it GOES.
    const goesTo = (/** @type {number} */ i) => /^(?:(?:home|up|down|over)\s+)*(?:to|into|towards)\b/i.test(tokens.slice(i + 1).join(' '));
    const back = !london && !lead.some(w => is(w, 'into')) && tokens.some((t, i) => (/^returning$/i.test(t) || (/^back$/i.test(t)
        && !/^and$/i.test(tokens[i - 1] ?? ''))) && !goesTo(i));
    // "Leave for Banbury", "leaving for Oxford": the word after says where it GOES, never where it comes from (4 Dec 2026).
    const leavesFor = lead.some((w, i) => is(w, 'leave') && is(lead[i + 1] ?? '', 'into'));
    const dir = london === 'to' || back || (london !== 'from' && !leavesFor && lead.some(w => is(w, 'origin'))) ? 'in' : 'out';
    return { inner, lead, dir };
}

/**
 * WHAT THE QUESTION SAYS, ONCE (Trains audit, 15 Dec 2026) — the arriving and leaving said OUTSIDE the time's own words, as
 * one record every cue rule reads (`readCue`), never a copy of its own. "Get to" after words the box does not read ("how do
 * I get to Aylesbury") was known to the `unclear` rule and not to the cue rules beside it, so "how do I get to Aylesbury
 * after 5pm" was answered as LEAVING after 17:00 where "get to Aylesbury after 5pm" arrived after it. The pattern is a
 * feature extractor: the facts first, then the rules that choose from them.
 * @param {{ near: string[], next: string[], lead: string[], inner: string[], arriveLondon: boolean, leaveLondon: boolean,
 *   arriveWordLondon: boolean, beLondon: boolean }} the
 */
function whatItSays({ near, next, lead, inner, arriveLondon, leaveLondon, arriveWordLondon, beLondon }) {
    const leavesOutside = leaveLondon || lead.some(w => is(w, 'leave'));
    return Object.freeze({
        /** An arrival: "arrive Aylesbury", "arriving Marylebone", "get to London", "be in Aylesbury", "how do I get to …". */
        arrives: arriveLondon || lead.some(w => is(w, 'arrive')) || saysGetTo(lead) || saysGetTo(near) || saysGetTo(inner),
        /** A leaving word before the place, or with the London end: "leaving Aylesbury", "leaving Marylebone". */
        leavesOutside,
        /** A leaving word anywhere before the time: those, and "Aylesbury, leaving 17:15". */
        leaveWord: leavesOutside || near.some(w => is(w, 'leave')),
        /** An arriving WORD, not "get to": "arriving Aylesbury", "Aylesbury arriving 9am", "arriving Marylebone". */
        arriveWord: arriveWordLondon || lead.some(w => is(w, 'arrive')) || near.some(w => is(w, 'arrive')),
        /** To BE there: "be in London", "need to be in Aylesbury" — so "from 5pm" is there by then. */
        beIn: beLondon || saysBeIn(lead) || saysBeIn(near) || saysBeIn(inner),
        /** "For" straight before the time: "Aylesbury for 17:15". */
        due: is(near[near.length - 1] ?? '', 'due'),
        /** "Latest" after the time: "17:15 latest", "9am at the latest". */
        latest: next.some(w => is(w, 'latest')),
    });
}

/**
 * THE CUE THE WORDS CHOOSE — the nearest cue word before the time decides; then "for" straight before it; then "onwards" or
 * "latest" after it; then what the rest of the question says (`whatItSays`). And `either` where a bare deadline ("before
 * 9am") does not say leave or arrive, so the answer offers both. Part of `readCue`.
 * @param {{ said: string|undefined, near: string[], k: number, next: string[], says: ReturnType<typeof whatItSays>,
 *   sides: Array<{ place: string[] }>, lead: string[], arriveWordLondon: boolean }} the
 * @returns {{ cue: Question['cue'], either: Question['either'] }}
 */
function chooseCue({ said, near, k, next, says, sides, lead, arriveWordLondon }) {
    /** @type {Question['cue']} every branch below sets it */
    let cue;
    /** @type {Question['either']} */
    let either = '';
    if (said && is(said, 'limit')) {
        // A deadline word says the time is a limit, not which kind: the nearest word before it that says decides —
        // "departing before 17:15", "arriving before 17:15" — then the rest of the question; else it is arriving by.
        let w = k - 1;
        while (w >= 0 && !is(near[w], 'leave') && !is(near[w], 'arrive')) w--;
        const how = near[w];
        cue = how ? (is(how, 'leave') ? 'leaveBy' : 'by')
            : says.arrives ? 'by'
            : says.leavesOutside ? 'leaveBy'
            : 'by';
        // "Before", "until" or "till" with nothing to say which: read as arriving by, and the answer offers leaving by.
        if (cue === 'by' && !how && !says.arrives && EITHER.has(said)) either = /** @type {Question['either']} */ (said);
    } else if (next[0] === 'earlier' && !says.arrives && !(said && is(said, 'arrive'))) {
        // "9am or earlier" is a deadline that does not say leave or arrive, as a bare "before 9am" is: both offered —
        // unless a leaving word said which ("leaving 9am or earlier").
        // An arriving word straight before the time says which too: "leaving Sudbury arriving 17:15 or earlier" was a
        // deadline to LEAVE by, and "arriving 9am or earlier" offered leaving by (generated questions, 3 Dec 2026).
        cue = says.leaveWord ? 'leaveBy' : 'by'; either = says.leaveWord ? '' : 'before';
    } else if (said === 'after' && (is(near[k - 1] ?? '', 'arrive') || (!near.slice(0, k).some(w => is(w, 'leave')) && says.arrives))) {
        // "Arriving after 17:15", "get to London after 17:15": the time is when the train GETS THERE, not when it leaves
        // (external review, 3 Dec 2026: the 17:30 from Marylebone was offered, arriving 18:21, before the 16:41's 17:40).
        cue = 'arriveAfter';
    } else if (is(next[0] ?? '', 'onwards') && (said ? is(said, 'arrive') : says.arrives && !says.leaveWord)) {
        // "Arriving 17:15 or later", "get to Aylesbury 5pm onwards": when the train GETS THERE, as "arriving after" is — read
        // as arriving BY 17:15 (the opposite), or as leaving Marylebone at 5pm (generated questions, 3 Dec 2026). Not where
        // a leaving word names the time: "leaving Marylebone 5pm or later to get to Aylesbury" leaves at 5pm (review, 4 Dec 2026).
        cue = 'arriveAfter';
    } else if (says.latest && (said ? is(said, 'leave') : !says.arrives && says.leavesOutside)) {
        // "Leaving 17:15 latest", "leaving Aylesbury 9am at the latest": a deadline to LEAVE by, as "leaving before" is —
        // read as leaving at 17:15 or later (the opposite), or as arriving by (generated questions, 3 Dec 2026).
        cue = 'leaveBy';
    } else if (said === 'from' && says.arrives && (lead.some(w => is(w, 'arrive')) || near.slice(0, k).some(w => is(w, 'arrive')) || arriveWordLondon)) {
        // "Arriving Aylesbury from 5pm": an arriving WORD says the time is when the train gets there (4 Dec 2026).
        cue = 'arriveAfter';
    } else {
        cue = said ? (is(said, 'arrive') ? 'by' : 'after')
            : says.due ? 'by'
            : is(next[0] ?? '', 'onwards') ? 'after'
            : says.latest ? 'by'
            : says.arrives ? 'by'
            // "Leaving Aylesbury at 17:15", "leave for Banbury 17:15": the leaving word says the time is when it leaves
            // (owner, 15 Dec 2026) — it was a guess, and the answer offered arriving by as if nothing had said which.
            : says.leavesOutside ? 'after'
            // "17:15 to Gerrards Cross", "the 17:15 to…": a train named by the time it leaves.
            : !sides[0].place.length && next[0] === 'to' ? 'after'
            : 'guess';
    }
    return { cue, either };
}

/**
 * WHEN THE PAGE MUST ASK (owner, 4 Dec 2026: an unclear question is never answered with a guess) — the two readings with
 * nothing to choose between them, and the cue a word after the time settles instead. Part of `readCue`.
 * @param {{ cue: Question['cue'], said: string|undefined, next: string[], says: ReturnType<typeof whatItSays>,
 *   london: 'to'|'from'|null, beLondon: boolean, timeBeforeArrive: boolean }} the
 * @returns {{ cue: Question['cue'], unclear: Question['unclear'] }}
 */
function askWhich({ cue, said, next, says, london, beLondon, timeBeforeArrive }) {
    /** @type {Question['unclear']} */
    let unclear = '';
    // Two readings, and nothing to choose between them: the page ASKS (`unclear`; owner, 4 Dec 2026). "Get to Aylesbury from
    // 5pm" and "get to Aylesbury from London 5pm or later" say the train gets there, but "from 5pm" and "from London 5pm"
    // say when it leaves. Not where a word says which, before the time or after it: "arriving … from 5pm", "leaving …
    // after 5pm", "… from 5pm leaving". "Get to" after words the box does not read counts ("how do I get to Aylesbury
    // from 5pm"; review, 4 Dec 2026). And "BE in Aylesbury from 5pm" is to be there by then: arriving by 17:00.
    if ((cue === 'after' || cue === 'arriveAfter') && says.arrives && !says.leaveWord && !says.arriveWord && (said === 'from' || london === 'from')) {
        if (said === 'from' && says.beIn) cue = 'by';
        else if (next.some(w => is(w, 'arrive'))) cue = 'arriveAfter';
        else if (next.some(w => is(w, 'leave'))) cue = 'after';
        else unclear = 'leaveOrArrive';
    }
    // "Get to Aylesbury from London 5pm": leaving London then, or there by then — a guess, asked (4 Dec 2026). Not with "by".
    else if (cue === 'by' && !said && london === 'from' && says.arrives && !says.leaveWord && !says.arriveWord && !beLondon
        && !says.due && !says.latest) unclear = 'leaveOrBy';
    // "Princes Risborough 7.05am arriving London": the 07:05 from there, or there by 07:05 (`timeBeforeArrive`).
    else if (cue === 'by' && !said && timeBeforeArrive && !says.due && !says.latest) unclear = 'leaveOrBy';
    return { cue, unclear };
}

/**
 * WHAT THE TIME MEANS — the cue (`Question['cue']`), whether a bare deadline offers the other reading too (`either`), and
 * whether the page must ASK (`unclear`) — from the words round the time and what the rest of the question says. Lifted
 * out of `parseQuestion` whole (an outside audit of v29.65: it was the bulk of that function's 221 branches), with the
 * same inputs it read there; `test/trains-questions*.test.mjs` and an equivalence run over every captured question hold
 * it to the same answers.
 * @param {{ sides: Array<{ lead: string[], place: string[], tail: string[] }>, lead: string[], inner: string[],
 *   london: 'to'|'from'|null, arriveLondon: boolean, leaveLondon: boolean, arriveWordLondon: boolean, beLondon: boolean,
 *   timeBeforeArrive: boolean }} the  the question as `parseQuestion` has read it so far
 * @returns {{ cue: Question['cue'], either: Question['either'], unclear: Question['unclear'] }}
 */
function readCue({ sides, lead, inner, london, arriveLondon, leaveLondon, arriveWordLondon, beLondon, timeBeforeArrive }) {
    const near = sides[0].place.length ? sides[0].tail : sides[0].lead;   // the words between the place and the time
    let k = near.length - 1;
    while (k >= 0 && !timeWord(near[k])) k--;
    const said = near[k];
    // The words after the time, past the part of the day said with it: "5.15 in the evening onwards", "7.30 this evening or
    // earlier" — read from "in", "onwards" was dropped for a guess and "or earlier" lost its offer of both (generated questions,
    // 3 Dec 2026).
    const after1 = sides[1]?.lead ?? [];
    const halfAt = after1.findIndex(w => HALF_WORDS[w]);
    const past = halfAt >= 0 && after1.slice(0, halfAt).every(w => ['in', 'the', 'this', 'at'].includes(w)) ? halfAt + 1 : 0;
    const next = after1.slice(past).filter(w => w !== 'or');   // "17:15 or later", "9am or earlier"
    const says = whatItSays({ near, next, lead, inner, arriveLondon, leaveLondon, arriveWordLondon, beLondon });
    const { cue: chosen, either } = chooseCue({ said, near, k, next, says, sides, lead, arriveWordLondon });
    const { cue, unclear } = askWhich({ cue: chosen, said, next, says, london, beLondon, timeBeforeArrive });
    return { cue, either, unclear };
}

/**
 * One typed line read as a question: place, time, direction, and what the time means. ("by" and "from" were
 * once dropped as joiners and both questions answered with a train FROM Marylebone.)
 *   - "by", "arriving", "arrive" before the time — or "arrive" before the place — a DEADLINE: last train
 *     there by then (`cue: 'by'`);
 *   - "from"/"leaving" before the PLACE, or "to Marylebone"/"to London" after it — COMING BACK (`dir: 'in'`);
 *     "from Marylebone" / "Marylebone to Aylesbury" (and "Marylebone 17:15 to Aylesbury") are the usual way
 *     out; "London Marylebone from Banbury" comes back;
 *   - "arriving"/"reaching"/"in" before Marylebone or London — coming back, the time when it reaches London
 *     (`cue: 'by'`);
 *   - "before", "until", "no later than" before the time are "by"; but "before", "until", "till" ALONE do not
 *     say leave or arrive, so the answer offers both (`either`); "by" alone stays arriving by;
 *   - "leaving"/"departing"/"leave"/"depart" before a deadline word — a deadline to LEAVE by (`cue:
 *     'leaveBy'`), as are "leaving Aylesbury before 9am" and "leaving Marylebone" with no arriving word;
 *   - "get to", "be in", "be at" before a place or London — a deadline to arrive by;
 *   - "after"/"from"/"leaving" before the time — the time it leaves. Any other time ("Aylesbury 17:15") is
 *     read so as a GUESS (`cue: 'guess'`) and the answer says what it took (`renderJourney`).
 * "From" straight before the TIME is still a time ("Chalfont and Latimer, from 0800").
 * AND THE WAYS A QUESTION IS PUT (owner, 30 Nov 2026):
 *   - "for 17:15", "arr 17:15", "17:15 latest" are there by 17:15 (`WORDS`);
 *   - a dash between two places is "to" — not one inside a name or beside a time;
 *   - "last train to Aylesbury" is the day's last train (`last`) — and "last", "first", "latest" or "earliest" without
 *     "train" where it opens or ends the line ("first to Oxford", "Oxford last"; owner, 15 Dec 2026); elsewhere it is said
 *     not to be read;
 *   - "leaving Aylesbury at 17:15": a leaving word before the place says the time is when it leaves, never a guess;
 *   - "need to be in", "customer wants to get to", "heading to", "return from" are joiners; "get to … before"
 *     is arriving by;
 *   - a time in words, a 12-hour time (`readTime`) above, a bare hour from 13 to 23, a day (`NAMED_DAYS`) and a date typed
 *     (`takeDates`; each dated by trains-journey.js → `dayDate`);
 *   - a part of the day the time is not in ("tonight 08:00") is not read, and asked (`clash`).
 * IN PHASES (v29.71, from an outside audit of v29.65; 221 branches in one function before): the London end (`readLondonEnd`),
 * the time and the place either side of it (`readTimeWords`), the way (`readDirection`) and what the time means (`readCue`).
 * HOW IT DECIDES (Trains audit, 15 Dec 2026): what the question says about arriving and leaving is gathered ONCE, in `says`
 * (`whatItSays`),
 * and every rule that chooses the cue or asks (`unclear`) reads it there — a fact known to one rule and not its neighbour
 * was how "how do I get to Aylesbury after 5pm" came to leave after 17:00.
 * @param {string} text
 * @param {Date|null} [now]  the clock, London's: a 12-hour time is read as the next to come from it (`readTime`); without
 *   one it is read exactly, as "5.15" is 05:15
 * @returns {Question}
 */
export function parseQuestion(text, now = null) {
    // "No later than" is "by", said at length, and "at the latest" is "latest": one word each, so none is left in the place.
    // And (the Trains page check, 2 Dec 2026): "earlier than" is "before", "later than" "after", "17:15 or before" "or earlier",
    // "or after" "or later", and "out of Marylebone" is "from Marylebone".
    // A run of spaces is one space, first: every phrase below is matched word by word, and "no  later than" or "six forty  five"
    // typed with two spaces were each left unread, a guess (generated questions, 3 Dec 2026).
    // A date typed is taken out first, so its figures are never read as the time (`takeDates`).
    const dated = takeDates(String(text ?? '').replace(/\s+/g, ' '));
    const spoken = spokenTime(dated.text.replace(/\bnot? later than\b/gi, ' by ').replace(/\bat the latest\b/gi, ' latest ')
        // "no earlier than 5pm", "not before 5pm" are AFTER 5pm — read first, or the "earlier than" below made them a deadline.
        .replace(/\bnot?\s+(?:earlier|sooner)\s+than\b/gi, ' after ').replace(/\bnot\s+before\b/gi, ' after ')
        // "not after 17:15" is BY 17:15: answered as "after", it gave the very trains ruled out (external review, 3 Dec 2026).
        .replace(/\bnot\s+after\b/gi, ' by ')
        .replace(/\b(?:earlier|sooner) than\b/gi, ' before ').replace(/\blater than\b/gi, ' after ')
        .replace(/\bor before\b(?!\s*\d)/gi, ' or earlier ').replace(/\bor after\b(?!\s*\d)/gi, ' or later ').replace(/\bout of\b/gi, ' from '));
    // Brackets, quotes and a question's end are not part of a word or a time: "(after 17:15)", "17:15?", "17:15." read as 17:15.
    let tokens = spoken.text.replace(/(\p{L})(?=\d)/gu, '$1 ').trim().split(/[\s,;]+/)
        // A full stop ends any word, not only a time: "Aylesbury to London." lost its London, and so its direction.
        // And any punctuation stuck to the end of a word, in one pass ("Denham:", "Islip).", "17:15)."), an arrow is a dash, and a
        // token of punctuation alone ("@", "/") is no word — each once reached the station search and found another station.
        .map(t => t.replace(/^[(["“'‘]+/, '').replace(/[)\]?!"”'’.:]+$/, '').replace(/^(?:-+>|→|=>|>)$/, '-'))
        .filter(t => /[\p{L}\p{N}&\-–—]/u.test(t));
    const lc = lower;
    /** Whether token `i` is part of a time (`timeAt`, below). @param {number} i */
    const isTime = (i) => isTimeIn(tokens, i);
    // A day named, with an "on", "this" or "next" before it, taken out of the place and kept (trains-journey.js → `dayDate`) —
    // first, so "Oxford last tomorrow" ends with its "last" (`atEdge`).
    const dayAt = tokens.findIndex(t => NAMED_DAYS[lc(t)]);
    const named0 = dayAt < 0 ? '' : NAMED_DAYS[lc(tokens[dayAt])];
    const dayFrom = dayAt > 0 && /^(?:on|this|next)$/i.test(tokens[dayAt - 1]) ? dayAt - 1 : dayAt;
    const dayWords = dayAt < 0 ? '' : tokens.splice(dayFrom, dayAt - dayFrom + 1).join(' ');
    // "Last train": the day's last, and "train" stays a joiner. "Train" may come a word or two later — "last Aylesbury train",
    // "first Banbury train" — and "final" says "last" (Trains audit, 4 Dec 2026: those gave the next train, "first" without a
    // word that it had not been read). And WITHOUT "train" where it opens or ends the line, past joining words ("first to
    // Oxford", "Oxford last", "the latest to Banbury please"; owner, 15 Dec 2026): dropped as a joiner, "first to Oxford" was
    // the next train from now. "Latest" and "earliest" beside a time are its deadline ("17:15 latest"), never the last train.
    // Anywhere else it is no joiner, so the answer says it was not read (`findStation` keeps it in `unused`).
    const trainSoon = (/** @type {number} */ i) => [1, 2].some(k => /^trains?$/i.test(tokens[i + k] ?? ''));
    /** Whether token `i` opens or ends the line, past words that only join. @param {number} i */
    const atEdge = (i) => tokens.slice(0, i).every(t => joiner(lc(t))) || tokens.slice(i + 1).every(t => joiner(lc(t)));
    /** Whether token `i`, an order word (`ORDER`), says first or last train. "Latest" and "earliest" after a time — past
     *  the part of the day too, "5.15 in the evening latest" — or straight before one are its deadline. @param {number} i */
    const ordered = (i) => trainSoon(i) || (atEdge(i)
        && !(/^(?:latest|earliest)$/i.test(tokens[i]) && (tokens.slice(0, i).some((_, j) => isTime(j)) || isTime(i + 1))));
    const lastAt = tokens.findIndex((t, i) => /^(?:last|latest|final)$/i.test(t) && ordered(i));
    if (lastAt >= 0) tokens.splice(lastAt, 1);
    const lastTrain = lastAt >= 0;
    // "First train": the day's first, and "train" stays a joiner. With a time it is that time's first train, as without "first".
    const firstAt = tokens.findIndex((t, i) => /^(?:first|1st|earliest)$/i.test(t) && ordered(i));   // "1st train" is no date (`takeDates`), so it is the first train
    if (firstAt >= 0) tokens.splice(firstAt, 1);
    // A date typed (`takeDates`) is the day, when it is the only one and can be read (`dateDay`) — with a weekday named only
    // when the date is that weekday ("Saturday 26 December"), and never with "today", "tonight" or "tomorrow", which name
    // their own date. Otherwise it is said not to be read (`unread`), as every date was before 15 December 2026.
    const date = dated.dates.length === 1 ? dateDay(dated.dates[0], now) : '';
    // Its weekday: with no year and no clock it cannot be known, and the weekday named is taken as said.
    const dateWeekday = !date ? '' : now || date.length > 5 ? WEEKDAY_NAMES[/** @type {Date} */ (dayDate(date, now ?? new Date(0))).getDay()] : named0;
    const agrees = !!date && (!named0 || (WEEKDAY_NAMES.includes(named0) && dateWeekday === named0));
    const day = agrees ? date : named0;
    const dayText = agrees ? [dayWords, dated.dates[0].whole].filter(Boolean).join(' ') : dayWords;
    const dateText = agrees ? '' : dated.dates.map(t => t.whole).join(' ');
    // A dash between a place and London is "to"; one joining a name to London ("Aylesbury-Marylebone") is split there.
    // Only with London on one side: "Haddenham - Thame Parkway" is one station's own name, dash and all.
    const word = placeWord;
    // A dash on one side only, "Banbury -Marylebone", is the same dash.
    tokens = tokens.flatMap((t, i) => /^[-–—]+$/.test(t) && word(tokens[i - 1]) && word(tokens[i + 1])
        && (LONDON.has(lc(tokens[i - 1])) || LONDON.has(lc(tokens[i + 1]))) ? ['to']
        : (/^([^-–—]*)[-–—]+([^-–—]*)$/.exec(t) ?? []).slice(1).some(p => LONDON.has(lc(p))) ? t.split(/[-–—]+/).flatMap((p, k) => k ? ['to', p] : [p]).filter(Boolean)
        // A name with dashes of its own, joined to London by one more: "Harrow-on-the-Hill-London".
        : /^(.+?)[-–—]+(london|marylebone|myb)$/i.exec(t)?.slice(1).flatMap((p, k) => k ? ['to', p] : [p])
            ?? /^(london|marylebone|myb)[-–—]+(.+)$/i.exec(t)?.slice(1).flatMap((p, k) => k ? ['to', p] : [p])
            ?? [t]);
    // The London end named: which way it says the train goes; then taken out, so the place is the other station (`readLondonEnd`).
    const end = readLondonEnd(tokens);
    tokens = end.tokens;
    const { london, arriveLondon, leaveLondon, arriveWordLondon, beLondon, timeBeforeArrive } = end;
    // The time typed, its words and the place either side of it (`readTimeWords`). It joins "5 10" into "5:10" in `tokens`.
    const { sides, place, timeText, time, read, hour, half, halfSaid, unread, clash } = readTimeWords({ tokens, spoken, day, dayWords, dateText, now });
    // Which way the train goes, and the words that open the place (`readDirection`).
    const { inner, lead, dir } = readDirection({ tokens, sides, london });
    // What the time is: the cue word nearest before it decides; then "for" straight before it; then "onwards" or "latest"
    // after it; then "arrive" before the place.
    // What the time means, and whether the page must ask (`readCue`): only where a time was typed.
    const { cue, either, unclear: cueUnclear } = timeText
        ? readCue({ sides, lead, inner, london, arriveLondon, leaveLondon, arriveWordLondon, beLondon, timeBeforeArrive })
        : { cue: /** @type {Question['cue']} */ (''), either: /** @type {Question['either']} */ (''), unclear: /** @type {Question['unclear']} */ ('') };
    let unclear = cueUnclear;
    // "First train to Aylesbury by 9am": the day's first train, or the last that gets there by 09:00? Asked (`unclear`).
    if (firstAt >= 0 && (cue === 'by' || cue === 'leaveBy')) unclear = 'firstOrBy';
    const last = lastTrain && cue !== 'by' && cue !== 'leaveBy';
    const first = firstAt >= 0 && !timeText && !last;
    return { place, timeText, time, dir, cue, either, unclear, last, first, day, dayText, readAs: time && (read.said || hour > 0) ? timeText : '',
        clock: !!time && read.clock, half, halfText: halfSaid ?? '', unread, dateText, clash };
}

/**
 * The question written back as the box reads it best, for a station chip ("Or did you mean"): station,
 * direction, time and cue.
 * @param {string} name  the station's name
 * An UNCLEAR question stays unclear (`unclear`): written back as one the box asks about again, never as one reading of it.
 * @param {Pick<Question, 'dir'|'cue'|'timeText'> & Partial<Pick<Question, 'time'|'either'|'unclear'|'last'|'first'|'dayText'|'halfText'>>} q
 * @returns {string}
 */
export function questionText(name, q) {
    const way = `${q.dir === 'in' ? 'from' : 'to'} ${name}`;
    const day = q.dayText ? `, ${q.dayText}` : '';
    // The part of the day said, kept: "Bicester North, after 7.30 in the evening" — dropped, a station chip made it 07:30.
    const half = q.halfText ? ` in the ${q.halfText}` : '';
    // Coming back, the time before "arriving London" (trains-question.js → `timeBeforeArrive`); going out, "get to … from London".
    if (q.unclear === 'leaveOrBy' && q.timeText) {
        return q.dir === 'in' ? `${name} ${q.timeText}${half} arriving London${day}` : `get to ${name} from London ${q.timeText}${half}${day}`;
    }
    if (q.unclear === 'leaveOrArrive' && q.timeText) {
        return q.dir !== 'in' && q.cue === 'arriveAfter' ? `get to ${name} from London ${q.timeText}${half} or later${day}`
            : `get to ${q.dir === 'in' ? `London from ${name}` : name} from ${q.timeText}${half}${day}`;
    }
    const where = q.last ? `last train ${way}` : q.first || q.unclear === 'firstOrBy' ? `first train ${way}` : q.dir === 'in' ? `from ${name}` : name;
    // A bare "before 17:15" stays bare (`either`); a time not read keeps "from": "after 9 to noon" was 11:51 (4 Dec 2026).
    const how = q.either || (q.cue === 'by' ? 'arriving by' : q.cue === 'leaveBy' ? 'leaving by' : q.cue === 'arriveAfter' ? 'arriving after' : q.time === null ? 'from' : 'after');
    return q.timeText ? `${where}, ${how} ${q.timeText}${half}${day}` : `${where}${day}`;
}


/**
 * The words that only describe a station, which no one names it by alone: "Road", "Street", "Cross", "Parkway". One of them
 * typed alone, that names a single station by a later word of its name, is no station: "London Bridge" was Smethwick
 * Galton Bridge, and "Marylebone Road" Sudbury & Harrow Road (Trains audit, 15 Dec 2026). A later word that is a PLACE —
 * "Wycombe", "Missenden", "Thame" — is how people name their station, and stays that station (`laterWord`).
 */
const NAME_FEATURES = new Set(['road', 'street', 'cross', 'green', 'hill', 'bridge', 'parkway', 'park', 'junction', 'heath', 'golf',
    'club', 'village', 'stadium', 'spa', 'quarter', 'north', 'vale']);

/**
 * ONE WORD THAT OPENS NO STATION'S NAME, BUT IS A LATER WORD OF SOME (owner, 15 Dec 2026): two stations or more is a choice,
 * ASKED as a town is ("Ruislip": South or West; "Parkway", "Hill", "Risborough") — the search chose the busier, unasked; one
 * station by a word that only describes it (`NAME_FEATURES`) is no station, and the closest are offered. Null for anything
 * else: more than one word, a word that opens a station's name ("Harrow" is Harrow-on-the-Hill), or one station by a place.
 * A short form typed alone ("pkwy") is read as the search reads it.
 * @param {string} name  one word, as typed
 * @param {Readonly<Record<string, string>>} stations
 * @param {readonly string[]} prefer
 * @returns {{ which: string[] }|{ closest: string[] }|null}
 */
function laterWord(name, stations, prefer) {
    const w = nameWords(name);
    if (!w || w.includes(' ')) return null;
    const words = (/** @type {string} */ c) => nameWords(stations[c] ?? '').split(' ');
    const hits = matchStations(stations, name, Infinity, prefer);
    if (hits.some(c => words(c)[0].startsWith(w))) return null;
    const later = hits.filter(c => words(c).slice(1).some(x => x.startsWith(w)));
    if (later.length >= 2) return { which: later.sort((a, b) => (stations[a] ?? a).localeCompare(stations[b] ?? b)) };
    const word = later.length === 1 ? words(later[0]).slice(1).find(x => x.startsWith(w)) : undefined;
    return word && NAME_FEATURES.has(word) ? { closest: later } : null;
}

/**
 * The station a place names by the Stations tab's search (`matchStations`): its first match (what Enter opens
 * there), and the rest for "or did you mean". One word that is only a LATER word of stations' names is asked, or no
 * station (`laterWord`).
 * `findStation` calls `matchStations` once a character in its closest-match loop, so its cost grows with the length
 * typed times the stations: about 80 ms at 600 characters. That is fine while `#trLookupInput` keeps `maxlength="200"`
 * (trains.html); remove the cap and this loop needs one too (Trains audit, 15 Dec 2026).
 * A STATION'S FULL NAME (or code), THEN WORDS THE BOX DOES NOT READ, is that station with the rest `unused`,
 * and the answer says so (`renderJourney`).
 * A TOWN WITH TWO STATIONS IS ASKED, NEVER CHOSEN (owner, 1 December 2026): "bicester" offers both
 * (`townStations`, `which`) — the search's busyness ranking turned with the timetable.
 * WORDS BEFORE IT the box does not read ("direct train to Aylesbury") are `unused` the same way.
 * Nothing matches → the CLOSEST: the matches of the longest beginning of three letters or more that finds any
 * ("aylsbury" → "ayl"). Never Marylebone: every train leaves from it.
 * @param {string} place
 * @param {Readonly<Record<string, string>>} stations
 * @param {readonly string[]} [prefer]  station codes, busiest first (the page passes the running timetable's: `searchOrder`)
 * @returns {{ crs: string|null, others: string[], closest: string[], which?: string[], town?: string, unused?: string }}  which —
 *   the stations a town's name names, to choose from; town — that name as typed; unused — the words before or after a
 *   station's (or town's) full name
 */
export function findStation(place, stations, prefer = []) {
    // A station's code is that station, before any town it is in: "SUD" is Sudbury & Harrow Road, not "which Sudbury?".
    const code = Object.keys(stations).find(c => c !== 'MYB' && c.toLowerCase() === place.trim().toLowerCase());
    if (code) return { crs: code, others: [], closest: [] };
    const town = townStations(stations, place);
    if (town.length) return { crs: null, others: [], closest: [], which: town, town: place.trim() };
    /** Whether `name` is station `c`'s whole name, or its code. "The Hawthorns" is named WITHOUT its "The" as often as with
     *  it, and the reader drops a "the" as a joining word, so "Hawthorns" followed by words the box does not read found no
     *  station ("to The Hawthorns from ten to six"; generated questions, 18 Dec 2026). @param {string} c @param {string} name */
    const fullName = (c, name) => {
        const own = nameWords(stations[c] ?? ''), said = nameWords(name);
        return own === said || own === `the ${said}` || c.toLowerCase() === name.toLowerCase();
    };
    /** A later word's answer (`laterWord`), with the words not read. @param {string} name @param {string} [unused] */
    const asLater = (name, unused) => {
        const later = laterWord(name, stations, prefer);
        return !later ? null : 'which' in later ? { crs: null, others: [], closest: [], which: later.which, town: name.trim(), ...unused ? { unused } : {} }
            : { crs: null, others: [], closest: later.closest };
    };
    const later = asLater(place);
    if (later) return later;
    const found = matchStations(stations, place, 4, prefer);
    if (found.length) return { crs: found[0], others: found.slice(1), closest: [] };
    const typed = place.trim().split(/\s+/);
    for (let n = typed.length - 1; n >= 1; n--) {
        const name = typed.slice(0, n).join(' ');
        const which = townStations(stations, name);
        if (which.length) return { crs: null, others: [], closest: [], which, town: name, unused: typed.slice(n).join(' ') };
        const word = asLater(name, typed.slice(n).join(' '));
        if (word) return word;
        const near = matchStations(stations, name, 4, prefer);
        const crs = near.find(c => fullName(c, name));
        if (crs) return { crs, others: near.filter(c => c !== crs), closest: [], unused: typed.slice(n).join(' ') };
    }
    // …and words BEFORE a station's full name: "direct train to Aylesbury", "fastest train to Banbury" — that station, and the
    // words it does not read are said, never a "No station matches" with Aylesbury in the box (external review, 3 Dec 2026).
    // Each word is tried as the name's first, a joining word too: skipped as a run, "direct train to The Hawthorns" lost its
    // "The" with the "to", and found no station (generated questions, 3 Dec 2026). Joining words are never said as unread — but
    // "latest" is no joiner here: "what is the latest to Oxford" said "what is" and dropped it (`ORDER`; 15 Dec 2026).
    for (let n = 1; n < typed.length; n++) {
        const name = typed.slice(n).join(' ');
        const said = typed.slice(0, n).filter(w => !WORDS.has(w.toLowerCase()) || ORDER.test(w)).join(' ');
        const which = townStations(stations, name);
        if (which.length) return { crs: null, others: [], closest: [], which, town: name, unused: said };
        const word = asLater(name, said);
        if (word) return word;
        const near = matchStations(stations, name, 4, prefer);
        const crs = near.find(c => fullName(c, name));
        if (crs) return { crs, others: near.filter(c => c !== crs), closest: [], unused: said };
    }
    // …and words on BOTH sides: "how do I get to Harrow on the Hill from ten to six" found no station at all, with Harrow-on-the-Hill
    // in the box (generated questions, 15 Dec 2026). A station's whole name is five words at most ("Seer Green and Jordans"),
    // so only runs that long are tried: a few hundred searches at the 200 characters the box holds.
    for (let a = 1; a < typed.length - 1; a++) {
        for (let b = Math.min(typed.length - 1, a + 5); b > a; b--) {
            const name = typed.slice(a, b).join(' ');
            const said = [...typed.slice(0, a).filter(w => !WORDS.has(w.toLowerCase()) || ORDER.test(w)), ...typed.slice(b)].join(' ');
            const which = townStations(stations, name);
            if (which.length) return { crs: null, others: [], closest: [], which, town: name, unused: said };
            const near = matchStations(stations, name, 4, prefer);
            const crs = near.find(c => fullName(c, name));
            if (crs) return { crs, others: near.filter(c => c !== crs), closest: [], unused: said };
        }
    }
    const q = place.trim();
    for (let n = q.length - 1; n >= 3; n--) {   // three letters at least: "no" of "noon" is the start of every North
        const near = matchStations(stations, q.slice(0, n), 4, prefer);
        if (near.length) return { crs: null, others: [], closest: near };
    }
    return { crs: null, others: [], closest: [] };
}
