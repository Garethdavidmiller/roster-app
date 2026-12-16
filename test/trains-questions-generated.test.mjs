// @lane hygiene
/**
 * trains-questions-generated.test.mjs — Find a train's reader, asked thousands of questions built from parts.
 * Run with: node scripts/run-tests.mjs test/trains-questions-generated.test.mjs   (no mocks; part of test:hygiene)
 *
 * WHY (external reviews, Nov–Dec 2026): test/trains-questions.mjs checks every wording somebody THOUGHT OF, and each
 * review kept finding a new one the box misread. So this builds questions the way people put them together — a station,
 * a way, a time cue, a time, a day, "first"/"last train", filler words, punctuation and case — and, because it builds
 * each from parts, it knows the reading each one should have. Four checks, on every question:
 *
 *   1. CHIP ROUND TRIP: asked again through the words a station chip writes back (`questionText`), the reading is kept —
 *      the station, time, cue (a 'guess' comes back as 'after', by design), way, day, first/last, either and half.
 *   2. NOISE: upper case, lower case, mixed case, extra spaces and a trailing "?", "." or "!" never change the reading
 *      (two of the seven kinds a question, in turn).
 *   3. TIME: a time read is always a real 'HH:MM', and the same time words, on the same clock, day and part of the day,
 *      always give the same time.
 *   4. NOTHING DROPPED SILENTLY: the reading is the one the parts say — OR the answer says a word was not read
 *      (`findStation`'s `unused`, `Question.unread`), OR it says the time could not be read (time null, timeText kept). The
 *      excuse covers only what was NOT read: the station, way, cue, either, first, last, day and unclear of what WAS read
 *      must still be the ones the parts mean (Trains audit, 15 Dec 2026: 148 questions over 60 seeds were excused with the cue
 *      turned, and "'' === ''" made every station the right one).
 *
 * DETERMINISTIC: a seeded generator (mulberry32) and a FIXED list of seeds, so CI asks the same questions every run and a
 * failure names its seed and its question. To explore, run with TRAINS_FUZZ_SEEDS=101,102,… (a new seed's failure is
 * then a line for test/trains-questions.mjs, with the reading it should have).
 *
 * UNCLEAR QUESTIONS ARE ASKED ON PURPOSE (owner, 4 Dec 2026: an unclear question is never answered with a guess). Each
 * must come back `unclear`, so the page asks which reading was meant (trains-cards.js), and a confident single reading
 * of one fails here:
 *   - "first train" with a DEADLINE ("first train to Aylesbury by 9am"): the day's first, or the last there by 09:00
 *     (`firstOrBy`);
 *   - "from" before the time after a way that says the train GETS there ("get to Aylesbury from 5pm", "how do I get to …"),
 *     or "get to Aylesbury from London" with an after-time ("… 5pm or later"): leaving then, or arriving then
 *     (`leaveOrArrive`). But "need to be in Aylesbury from 5pm" is to be there by then: arriving by 17:00.
 *   - a bare time after "get to Aylesbury from London" ("… 5pm", "… at 5pm"): leaving London then, or there by then
 *     (`leaveOrBy`; owner, 4 Dec 2026).
 * And two that read clearly: "first train … arriving after 9am" is the first to get there after 09:00, and "last train …
 * arriving after 22:00" the last to (`journey` once dropped `last` there).
 *
 * WHAT IS NOT GENERATED, AND WHY — each a judgement call left to the owner, never a parser change (3 Dec 2026):
 *   - a part of the day ("in the evening") with a time that already says it ("5pm", "17:15") or with "tonight".
 *   ("Tonight" with a daytime time on the 24-hour clock, "tonight 08:00", IS generated since 15 December 2026: the owner
 *   decided it is not read, and asked — `Question.clash`.)
 *   - "for" before a time after a way that says LEAVING ("leaving Aylesbury for 9am"): read as arriving by 09:00. "For 9am"
 *     may be the time to leave or the time to be there.
 *
 * WHAT THE PARTS FOUND (3 Dec 2026), each now a line in test/trains-questions.mjs: two spaces in a phrase ("no  later
 * than"); "onwards"/"or earlier" after a part of the day; "arriving 5pm or later" read as arriving BY; "leaving 17:15
 * latest" read as leaving AFTER; a closing bracket after a spoken time ("(six forty five)" was 18:40); "from" after words
 * not read ("what time is the next train from Chorleywood" went out); and "The Hawthorns" after words not read.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestion, questionText, findStation } from '../trains-question.js';
import { searchOrder } from '../trains-station-search.js';
import { TIMETABLES, STATIONS } from '../trains-data.js';

/** The seeds CI asks: fixed, so every run asks the same questions. */
const SEEDS = (process.env.TRAINS_FUZZ_SEEDS ?? '1,2,3,5,8,13,21,34,55,89,144,233').split(',').map(Number);
/** Questions per seed. */
const PER_SEED = 300;
/** Equal matches as the page orders them on the timetable running now (`searchOrder`). */
const PREFER = searchOrder(TIMETABLES, false);

/** mulberry32: a small seeded pseudo-random generator, 0 ≤ n < 1. @param {number} seed */
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ── THE PARTS ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Every station but Marylebone, by its printed name — and the ways it is typed: "&" as "and", hyphens as spaces, lower
 * case, its code. A town with two stations names both (`which`), never one.
 * @type {{ text: string, crs: string|null, which?: string[] }[]}
 */
const PLACES = [
    ...Object.entries(STATIONS).filter(([crs]) => crs !== 'MYB').flatMap(([crs, name]) => [
        { text: name, crs },
        ...(name.includes('&') ? [{ text: name.replace('&', 'and'), crs }] : []),
        ...(name.includes('-') ? [{ text: name.replace(/-/g, ' '), crs }] : []),
    ]),
    ...['AYS', 'HWY', 'BAN', 'HDM', 'GER'].map(crs => ({ text: crs, crs })),
    { text: 'Bicester', crs: null, which: ['BCS', 'BIT'] },
    { text: 'Birmingham', crs: null, which: ['BMO', 'BSW'] },
    { text: 'Stratford', crs: null, which: ['STY', 'SAV'] },
    { text: 'Sudbury', crs: null, which: ['SUD', 'SDH'] },
];

/** The London end, as people name it. */
const LONDON_NAMES = ['Marylebone', 'London', 'London Marylebone', 'MYB'];

/**
 * The way: a template with {S} for the station and {L} for the London end. `says` — the way itself says the time is when
 * the train gets there ("get to Aylesbury") or leaves ("leaving Aylesbury"), which the cue then reads by (`CUES`);
 * `simple` — a time may come before it ("after 17:15 to Aylesbury"); `train` — "first train" or "last train" may open it;
 * `gets` — it says the train gets there with no arriving WORD ("get to", "be in"), so "from 5pm" after it is unclear;
 * `fromLondon` — "from London" names when it leaves too ("get to Aylesbury from London"), so an after-time is unclear;
 * `be` — "be in": to be THERE from a time, so "from 5pm" after it is arriving by 17:00.
 * @typedef {{ t: string, dir: 'out'|'in', says?: 'arrive'|'leave', simple?: boolean, train?: boolean, gets?: boolean, fromLondon?: boolean, be?: boolean }} Way
 * @type {Way[]}
 */
const WAYS = [
    { t: '{S}', dir: 'out', simple: true },
    { t: 'to {S}', dir: 'out', simple: true, train: true },
    { t: '{L} to {S}', dir: 'out' },
    { t: 'from {L} to {S}', dir: 'out' },
    { t: 'to {S} from {L}', dir: 'out', train: true },
    { t: '{S} from {L}', dir: 'out' },
    { t: '{S} out of {L}', dir: 'out' },
    { t: 'out of {L} to {S}', dir: 'out' },
    { t: '{S} ex {L}', dir: 'out' },
    { t: 'going back to {S}', dir: 'out' },
    // A trip back that names where it GOES (4 Dec 2026: each was answered with a train FROM the station).
    { t: 'back home to {S}', dir: 'out' },
    { t: 'get back to {S}', dir: 'out' },
    { t: 'returning home to {S}', dir: 'out' },
    { t: 'back up to {S}', dir: 'out' },
    // Leaving FOR a place: the train goes there, and "by" is leaving by (4 Dec 2026: answered as coming back).
    { t: 'leave for {S}', dir: 'out', says: 'leave' },
    { t: 'leaving for {S}', dir: 'out', says: 'leave' },
    { t: 'departing for {S}', dir: 'out', says: 'leave' },
    { t: 'going to {S}', dir: 'out' },
    { t: 'heading to {S}', dir: 'out' },
    { t: '{L} - {S}', dir: 'out' },
    { t: 'from {S}', dir: 'in', simple: true, train: true },
    { t: '{S} to {L}', dir: 'in' },
    { t: 'from {S} to {L}', dir: 'in', train: true },
    { t: '{S} coming back', dir: 'in' },
    { t: '{S} back', dir: 'in' },
    { t: 'back from {S}', dir: 'in' },
    { t: 'coming back from {S}', dir: 'in' },
    { t: 'returning from {S}', dir: 'in' },
    { t: '{L} from {S}', dir: 'in' },
    { t: '{S} - {L}', dir: 'in' },
    { t: 'arriving {S}', dir: 'out', says: 'arrive' },
    { t: 'get to {S}', dir: 'out', says: 'arrive', gets: true },
    { t: 'need to be in {S}', dir: 'out', says: 'arrive', gets: true, be: true },
    { t: 'how do I get to {S}', dir: 'out', says: 'arrive', gets: true },
    { t: 'get to {S} from {L}', dir: 'out', says: 'arrive', gets: true, fromLondon: true },
    { t: 'getting to {S} from {L}', dir: 'out', says: 'arrive', gets: true, fromLondon: true },
    { t: 'need to get to {S} from {L}', dir: 'out', says: 'arrive', gets: true, fromLondon: true },
    { t: '{S} arriving {L}', dir: 'in', says: 'arrive' },
    { t: 'from {S} arriving {L}', dir: 'in', says: 'arrive' },
    { t: 'get to {L} from {S}', dir: 'in', says: 'arrive', gets: true },
    { t: 'be in {L} from {S}', dir: 'in', says: 'arrive', gets: true, be: true },
    { t: 'leaving {S}', dir: 'in', says: 'leave', train: true },
    { t: 'departing {S}', dir: 'in', says: 'leave' },
];

/**
 * What the time is: the words before it (`pre`) and after it (`post`), and the reading they mean — `cue` and `either`
 * alone, `arrive` after a way that says the train gets there, `leave` after one that says it leaves. A way a cue's
 * reading is the owner's to decide is `skip`ped (the header).
 * @typedef {{ cue: 'after'|'arriveAfter'|'by'|'leaveBy'|'guess', either?: string, unclear?: string }} Reading
 * @typedef {Reading & { pre: string, post?: string, arrive?: Reading, gets?: Reading, leave?: Reading, skip?: ('arrive'|'leave')[] }} Cue
 * @type {Cue[]}
 */
const CUES = [
    // After a way that says LEAVING ("leaving Aylesbury at 17:15"), the time is when it leaves: no guess (owner, 15 Dec 2026).
    { pre: '', cue: 'guess', arrive: { cue: 'by' }, leave: { cue: 'after' } },
    { pre: 'at', cue: 'guess', arrive: { cue: 'by' }, leave: { cue: 'after' } },
    { pre: 'around', cue: 'guess', arrive: { cue: 'by' }, leave: { cue: 'after' } },
    { pre: 'after', cue: 'after', arrive: { cue: 'arriveAfter' } },
    { pre: 'from', cue: 'after', arrive: { cue: 'arriveAfter' }, gets: { cue: 'after', unclear: 'leaveOrArrive' } },
    { pre: 'leaving', cue: 'after' },
    { pre: 'departing', cue: 'after' },
    { pre: 'not before', cue: 'after', arrive: { cue: 'arriveAfter' } },
    { pre: 'no earlier than', cue: 'after', arrive: { cue: 'arriveAfter' } },
    { pre: 'later than', cue: 'after', arrive: { cue: 'arriveAfter' } },
    { pre: '', post: 'onwards', cue: 'after', arrive: { cue: 'arriveAfter' } },
    { pre: '', post: 'or later', cue: 'after', arrive: { cue: 'arriveAfter' } },
    { pre: '', post: 'or after', cue: 'after', arrive: { cue: 'arriveAfter' } },
    { pre: 'by', cue: 'by', leave: { cue: 'leaveBy' } },
    { pre: 'no later than', cue: 'by', leave: { cue: 'leaveBy' } },
    { pre: 'not after', cue: 'by', leave: { cue: 'leaveBy' } },
    { pre: 'for', cue: 'by', skip: ['leave'] },
    { pre: 'arriving', cue: 'by' },
    { pre: 'arr', cue: 'by' },
    { pre: 'arriving by', cue: 'by' },
    { pre: 'arrive by', cue: 'by' },
    { pre: 'arriving before', cue: 'by' },
    { pre: 'reaching', cue: 'by' },
    { pre: '', post: 'latest', cue: 'by', leave: { cue: 'leaveBy' } },
    { pre: '', post: 'at the latest', cue: 'by', leave: { cue: 'leaveBy' } },
    { pre: 'before', cue: 'by', either: 'before', arrive: { cue: 'by' }, leave: { cue: 'leaveBy' } },
    { pre: 'until', cue: 'by', either: 'until', arrive: { cue: 'by' }, leave: { cue: 'leaveBy' } },
    { pre: 'till', cue: 'by', either: 'till', arrive: { cue: 'by' }, leave: { cue: 'leaveBy' } },
    { pre: 'earlier than', cue: 'by', either: 'before', arrive: { cue: 'by' }, leave: { cue: 'leaveBy' } },
    { pre: '', post: 'or earlier', cue: 'by', either: 'before', arrive: { cue: 'by' }, leave: { cue: 'leaveBy' } },
    { pre: '', post: 'or before', cue: 'by', either: 'before', arrive: { cue: 'by' }, leave: { cue: 'leaveBy' } },
    { pre: 'leaving by', cue: 'leaveBy' },
    { pre: 'leave by', cue: 'leaveBy' },
    { pre: 'leaving before', cue: 'leaveBy' },
    { pre: 'departing before', cue: 'leaveBy' },
    { pre: 'departing by', cue: 'leaveBy' },
    { pre: 'leaving', post: 'latest', cue: 'leaveBy' },
    { pre: 'departing', post: 'at the latest', cue: 'leaveBy' },
    { pre: 'arriving after', cue: 'arriveAfter' },
    { pre: 'arriving', post: 'or later', cue: 'arriveAfter' },
    { pre: 'arriving', post: 'onwards', cue: 'arriveAfter' },
    { pre: 'arriving', post: 'or earlier', cue: 'by' },
];

/**
 * Times as people type them. `exact` — the reading whatever the clock; else `h`/`m` on a 12-hour clock with no a.m. or
 * p.m., read by day, part of the day and clock (`twelveHour`). `span` — after "from" it is no time: "from ten to six" may be
 * from 10:00 to 06:00, as "from 9 to noon" is (owner, 15 Dec 2026), so the box says it did not read it.
 * @type {{ text: string, exact?: string, h?: number, m?: number, span?: boolean }[]}
 */
const TIMES = [
    { text: '17:15', exact: '17:15' }, { text: '1715', exact: '17:15' }, { text: '17.15', exact: '17:15' },
    { text: '08:00', exact: '08:00' }, { text: '0800', exact: '08:00' }, { text: '21:00', exact: '21:00' },
    { text: '23:30', exact: '23:30' }, { text: '00:30', exact: '00:30' }, { text: '13:05', exact: '13:05' },
    { text: '5pm', exact: '17:00' }, { text: '5 pm', exact: '17:00' }, { text: '5.15pm', exact: '17:15' },
    { text: '5:15 p.m.', exact: '17:15' }, { text: '9am', exact: '09:00' }, { text: '9.30am', exact: '09:30' },
    { text: '11.45 PM', exact: '23:45' }, { text: '12pm', exact: '12:00' }, { text: '12am', exact: '00:00' },
    { text: 'noon', exact: '12:00' }, { text: 'midday', exact: '12:00' }, { text: '12 noon', exact: '12:00' },
    { text: 'midnight', exact: '00:00' },
    { text: 'half five pm', exact: '17:30' }, { text: 'five pm', exact: '17:00' },
    { text: 'quarter to twelve pm', exact: '11:45' }, { text: 'quarter to twelve am', exact: '23:45' },
    { text: 'seven forty-two pm', exact: '19:42' },
    { text: '5.15', h: 5, m: 15 }, { text: '5:15', h: 5, m: 15 }, { text: '7.30', h: 7, m: 30 }, { text: '1.05', h: 1, m: 5 },
    { text: '9.45', h: 9, m: 45 }, { text: '12.30', h: 12, m: 30 }, { text: '11:20', h: 11, m: 20 },
    { text: '5 10', h: 5, m: 10 }, { text: '545', h: 5, m: 45 },
    { text: 'half five', h: 5, m: 30 }, { text: 'half past six', h: 6, m: 30 }, { text: 'quarter past 5', h: 5, m: 15 },
    { text: 'quarter to six', h: 5, m: 45 }, { text: 'ten to six', h: 5, m: 50, span: true }, { text: 'twenty past five', h: 5, m: 20 },
    { text: "five o'clock", h: 5, m: 0 }, { text: 'six forty five', h: 6, m: 45 }, { text: 'seven nineteen', h: 7, m: 19 },
    { text: 'half nine', h: 9, m: 30 }, { text: 'five past nine', h: 9, m: 5 },
];

/** Days, and the day each names (`Question.day`) — and the part of the day, where one is said with it. */
const DAYS = [
    { text: 'tomorrow evening', day: 'tomorrow', half: 'pm' }, { text: 'tomorrow morning', day: 'tomorrow', half: 'am' },
    { text: 'Saturday night', day: 'saturday', half: 'night' }, { text: 'on Tues', day: 'tuesday' }, { text: 'weds', day: 'wednesday' },
    { text: 'tommorow', day: 'tomorrow' },
    { text: 'today', day: 'today' }, { text: 'tomorrow', day: 'tomorrow' }, { text: 'tmrw', day: 'tomorrow' },
    { text: 'tonight', day: 'tonight' }, { text: 'on Saturday', day: 'saturday' }, { text: 'Saturday', day: 'saturday' },
    { text: 'on sat', day: 'saturday' }, { text: 'next Tuesday', day: 'tuesday' }, { text: 'on Sunday', day: 'sunday' },
    { text: 'this Friday', day: 'friday' },
    // A date typed, read as the next time it comes round (owner, 15 Dec 2026): asked on 30 November, each is this December's
    // or next January's — inside the books.
    { text: '26 Dec', day: '12-26' }, { text: 'on 24 December', day: '12-24' }, { text: 'Boxing Day', day: '12-26' },
    { text: "New Year's Day", day: '01-01' }, { text: '31/12', day: '12-31' }, { text: 'Christmas Eve', day: '12-24' },
    { text: 'on Dec 27', day: '12-27' }, { text: 'on 2 January', day: '01-02' },
];

/** A part of the day, said after a time on a 12-hour clock. */
const HALVES = [
    { text: 'in the morning', half: 'am' }, { text: 'in the afternoon', half: 'pm' }, { text: 'in the evening', half: 'pm' },
    { text: 'at night', half: 'night' }, { text: 'this evening', half: 'pm' },
];

/** "First train", "last train" — and "next train", which says neither — and "first", "last" opening the line with no "train"
 *  (owner, 15 Dec 2026: "first to Oxford" was the next train from now). */
const TRAINS = [{ text: 'first', first: true }, { text: 'last', last: true }, { text: 'the earliest', first: true }, { text: 'the latest', last: true },
    { text: 'first train', first: true }, { text: 'last train', last: true }, { text: 'the last train', last: true },
    { text: 'the first train', first: true }, { text: 'last trains', last: true }, { text: 'the earliest train', first: true },
    { text: 'the latest train', last: true }, { text: 'next train' }, { text: 'what time is the next train' }, { text: 'direct train' },
    { text: 'the fastest train' }];

/** Words that join, and change nothing. */
const LEADS = ['please', 'customer wants', 'I need', 'we need'];
const TAILS = ['please'];

/** The clocks a question is asked at, 'HH:MM' on Monday 30 November 2026. */
const CLOCKS = ['04:00', '12:00', '19:40'];

/**
 * A 12-hour time with no a.m. or p.m., as the box should read it (trains-question.js → `readTime`, the owner's rule of 30
 * Nov 2026): the part of the day said decides first; "tonight" makes 5:00–12:59 the evening; another day, or 8:00–12:59,
 * is as typed; else the next to come from the clock.
 * @param {number} h @param {number} m @param {string} day @param {string} half @param {string} clock
 */
function twelveHour(h, m, day, half, clock) {
    const hhmm = (/** @type {number} */ hh) => `${String(hh % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    if (half === 'am') return hhmm(h % 12);
    if (half === 'pm') return hhmm(h % 12 + 12);
    if (half === 'night' || day === 'tonight') return hhmm(h >= 5 ? h + 12 : h);
    if (h > 7 || !['', 'today'].includes(day)) return hhmm(h);
    const from = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
    const ahead = (/** @type {number} */ t) => (t - from + 1440) % 1440;
    return hhmm(ahead(h * 60 + m) <= ahead(h * 60 + m + 720) ? h : h + 12);
}

/**
 * @typedef {object} Expected
 * @property {string|null} crs
 * @property {string[]} [which]
 * @property {'out'|'in'} dir
 * @property {string} cue
 * @property {string|null} time
 * @property {string} either
 * @property {string} unclear
 * @property {boolean} last
 * @property {boolean} first
 * @property {string} day
 * @property {string} half
 */

/**
 * One question, built from parts, with the reading the parts mean.
 * @param {() => number} rnd
 * @returns {{ ask: string, clock: string, want: Expected, timeKey: string }}
 */
function generate(rnd) {
    const pick = /** @type {<T>(xs: readonly T[]) => T} */ ((xs) => xs[Math.floor(rnd() * xs.length)]);
    const maybe = (/** @type {number} */ p) => rnd() < p;
    const place = pick(PLACES);
    const way = pick(WAYS);
    const london = pick(LONDON_NAMES);
    const clock = pick(CLOCKS);
    const timed = maybe(0.85);
    const time = timed ? pick(TIMES) : null;
    let cue = timed ? pick(CUES) : null;
    if (cue && way.says && cue.skip?.includes(way.says)) cue = CUES[0];
    // "From ten to six": not read, and said so — the question reads as if no time were typed (`span`).
    const refused = !!time?.span && cue?.pre === 'from';
    /** The reading the cue means after this way. @type {Reading|null} */
    let meant = !cue || refused ? null : (way.says === 'arrive' ? (way.gets ? cue.gets : null) ?? cue.arrive : way.says === 'leave' ? cue.leave : null) ?? cue;
    // "Need to be in Aylesbury from 5pm": to be there from 17:00, so arriving by it.
    if (cue?.pre === 'from' && way.be) meant = { cue: 'by' };
    // "Get to Aylesbury from London after 5pm": leaving London then, or getting there then — unless a word says which.
    if (cue && meant && way.fromLondon && ['after', 'arriveAfter'].includes(meant.cue) && !/^(?:arr|reach|leav|depart)/.test(cue.pre)) meant = { ...meant, unclear: 'leaveOrArrive' };
    // "Get to Aylesbury from London 5pm", "… at 5pm", "… around 5pm": leaving London then, or there by then (owner, 4 Dec 2026).
    if (cue && meant && way.fromLondon && meant.cue === 'by' && ['', 'at', 'around'].includes(cue.pre) && !cue.post) meant = { ...meant, unclear: 'leaveOrBy' };
    // "the 17:15 to Aylesbury": a train named by the time it leaves.
    const named = timed && cue?.pre === '' && !cue.post && way.t === 'to {S}' && maybe(0.3);
    if (named) meant = { cue: 'after' };
    if (refused) meant = null;
    // First or last train: only opening a way that allows it. "First" with a deadline is unclear, and asked (the header).
    let train = way.train && maybe(0.3) ? pick(TRAINS) : null;
    if (named) train = null;
    if (train?.first && meant && ['by', 'leaveBy'].includes(meant.cue)) meant = { ...meant, unclear: 'firstOrBy' };
    // A part of the day: only after a 12-hour time that does not say it already.
    const half = time && time.h !== undefined && maybe(0.25) ? pick(HALVES) : null;
    let dayPart = maybe(0.35) ? pick(DAYS) : null;
    if (dayPart?.day === 'tonight' && half) dayPart = null;
    // "Tonight 08:00": the day and a time on the 24-hour clock disagree, so the time is not read, and the box asks which was
    // meant (owner, 15 Dec 2026). Tonight runs from 17:00 to 04:59.
    const clash = dayPart?.day === 'tonight' && !!time?.exact && time.exact >= '05:00' && time.exact < '17:00';
    // A day said with its part ("tomorrow evening"): only with a 12-hour time that does not say it already, or no time.
    if (dayPart?.half && (half || time?.exact)) dayPart = null;
    const halfWant = time && !refused ? half?.half ?? dayPart?.half ?? '' : '';
    const day = dayPart?.day ?? '';
    const timeWant = !time || refused || clash ? null : time.exact ?? twelveHour(/** @type {number} */ (time.h), /** @type {number} */ (time.m), day, halfWant, clock);

    const S = place.text;
    let where = way.t.replace('{S}', S).replace('{L}', london);
    if (train) where = `${train.text} ${where}`;
    const timePhrase = !time || !cue ? '' : [cue.pre, time.text, half?.text ?? '', cue.post ?? ''].filter(Boolean).join(' ');
    /** @type {string[]} */
    let parts;
    // "after 17:15 to Aylesbury" — and "at 17:15 to Aylesbury" names a train by the time it leaves, as "the 17:15 to" does.
    const timeFirst = !named && !!timePhrase && !!way.simple && !train && !!cue?.pre && maybe(0.25);
    if (timeFirst && meant?.cue === 'guess' && way.t === 'to {S}') meant = { cue: 'after' };
    if (named) parts = ['the', /** @type {NonNullable<typeof time>} */ (time).text, half?.text ?? '', where];
    else if (timeFirst) parts = [timePhrase, where];
    else parts = [where + (timePhrase && maybe(0.3) ? (way.t === '{S}' && maybe(0.3) ? ':' : ',') : ''), timePhrase && maybe(0.08) ? `(${timePhrase})` : timePhrase];
    if (dayPart) {
        const at = rnd();
        if (at < 0.5) parts.push(dayPart.text);
        else if (at < 0.8 && !named) parts.splice(parts.length - 1, 0, dayPart.text);
        else parts.unshift(dayPart.text);
    }
    if (maybe(0.15)) parts.unshift(pick(LEADS));
    if (maybe(0.1)) parts.push(pick(TAILS));
    const ask = parts.filter(Boolean).join(' ');

    const last = !!train?.last && !(meant && (meant.cue === 'by' || meant.cue === 'leaveBy'));
    /** @type {Expected} */
    const want = {
        crs: place.crs, which: place.which, dir: way.dir, cue: meant?.cue ?? '', time: timeWant, either: meant?.either ?? '', unclear: meant?.unclear ?? '',
        last, first: !!train?.first && (!timed || refused) && !last, day, half: halfWant,
    };
    return { ask, clock, want, timeKey: time ? `${time.text}|${clock}|${day}|${halfWant}` : '' };
}

// ── READING ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Monday 30 November 2026 at a clock 'HH:MM'. @param {string} clock */
const at = (clock) => new Date(2026, 10, 30, Number(clock.slice(0, 2)), Number(clock.slice(3)));

/**
 * What the page makes of a typed line: the reader's answer, and the station found as the page finds it.
 * @param {string} ask @param {string} clock
 */
function read(ask, clock) {
    const q = parseQuestion(ask, at(clock));
    const found = q.place ? findStation(q.place, STATIONS, PREFER) : null;
    return { q, found };
}

/** A reading as one line, less the words it says it did not read (`said`). @param {ReturnType<typeof read>} r */
const core = ({ q, found }) => [
    found?.crs ?? (found?.which ? `which ${found.which.join(' ')}` : `“${q.place}”`), q.dir, q.cue || "''", q.time ?? 'null',
    q.either ? `either ${q.either}` : '', q.unclear ? `unclear ${q.unclear}` : '', q.last ? 'last' : '', q.first ? 'first' : '', q.day ? `day ${q.day}` : '',
    q.half ? `half ${q.half}` : '',
].filter(Boolean).join(' ');
/** The words a reading says it did not read: the answer says them. @param {ReturnType<typeof read>} r */
const said = ({ q, found }) => [found?.unused ? `unused “${found.unused}”` : '', q.unread ? `unread “${q.unread}”` : ''].filter(Boolean).join(' ');
/** A reading as one line, for comparing and for the table. @param {ReturnType<typeof read>} r */
const shown = (r) => [core(r), said(r)].filter(Boolean).join(' ');

/** The expected reading as the same line, less what it cannot know (unused words). @param {Expected} w */
const shownWant = (w) => [
    w.crs ?? `which ${w.which?.join(' ')}`, w.dir, w.cue || "''", w.time ?? 'null', w.either ? `either ${w.either}` : '', w.unclear ? `unclear ${w.unclear}` : '',
    w.last ? 'last' : '', w.first ? 'first' : '', w.day ? `day ${w.day}` : '', w.half ? `half ${w.half}` : '',
].filter(Boolean).join(' ');

/** Rows as a table, each column as wide as its widest cell. @param {string[][]} rows */
function table(rows) {
    const widths = rows[0].map((_, c) => Math.max(...rows.map(r => r[c].length)));
    return rows.map(r => r.map((cell, c) => cell.padEnd(widths[c])).join(' │ ').trimEnd()).join('\n');
}

/** The first rows of a failure table, and how many more. @param {string} title @param {string[][]} rows @param {string[]} head */
function report(title, rows, head) {
    const shownRows = rows.slice(0, 40);
    return `${rows.length} ${title}:\n\n${table([head, ...shownRows])}\n${rows.length > shownRows.length ? `…and ${rows.length - shownRows.length} more\n` : ''}`;
}

/** Every generated question, every seed: built once, checked by each test below. */
const ASKED = SEEDS.flatMap(seed => {
    const rnd = mulberry32(seed);
    return Array.from({ length: PER_SEED }, () => ({ seed, ...generate(rnd) }));
});
/** Each question's reading, read once. */
const READINGS = ASKED.map(g => read(g.ask, g.clock));

test(`generated questions (${SEEDS.length} seeds × ${PER_SEED}): the reading is the one the parts mean, or a word is said not to be read`, (t) => {
    /** @type {string[][]} */
    const wrong = [];
    /** @type {string[]} */
    const excused = [];
    ASKED.forEach((g, i) => {
        const r = READINGS[i];
        const got = shown(r);
        const ok = core(r) === shownWant(g.want)
            ? true
            // A word said not to be read, or a time said not to be readable: the answer says so, never a silent drop — but
            // never with a DIFFERENT time ("six forty five)" was 18:40, "five" said not to be read) or the other way ("what time
            // is the next train from Chorleywood" went OUT, "what time is" said): a wrong train all the same.
            : !!(r.found?.unused || r.q.unread || (r.q.time === null && r.q.timeText)) && (r.q.time === null || r.q.time === g.want.time)
                && r.q.dir === g.want.dir
                // …and never an unclear question answered as one reading, nor a clear one asked about (owner, 4 Dec 2026).
                && r.q.unclear === g.want.unclear
                // …nor with what the time MEANS changed, nor the day, nor first or last: a word said unread is no excuse for
                // another reading of the words that WERE read. Compared only the time and the way, 148 questions over 60 seeds
                // were excused with the cue turned — "how do I get to Aylesbury after 5pm" LEAVING after 17:00 (Trains audit,
                // 15 Dec 2026).
                && r.q.cue === g.want.cue && r.q.either === g.want.either && r.q.first === g.want.first && r.q.last === g.want.last
                && r.q.day === g.want.day;
        // …but only where the station is the one asked: a word said unread is no excuse for another station. A station is
        // compared by its code; a town by the stations offered. ("'' === ''" made every station right, whatever was found.)
        const right = g.want.crs !== null ? r.found?.crs === g.want.crs : (r.found?.which ?? []).join(' ') === (g.want.which ?? []).join(' ');
        if (!ok || !right) wrong.push([String(g.seed), g.clock, `“${g.ask}”`, shownWant(g.want), got]);
        else if (core(r) !== shownWant(g.want)) excused.push(`seed ${g.seed} “${g.ask}”: ${got}`);
    });
    // The unclear questions are really asked, every run: a generator that stopped making them would test nothing.
    for (const kind of ['firstOrBy', 'leaveOrArrive', 'leaveOrBy']) {
        const n = ASKED.filter(g => g.want.unclear === kind).length;
        t.diagnostic(`${n} asked are unclear (${kind})`);
        assert.ok(n >= 10, `only ${n} generated questions are unclear (${kind})`);
    }
    // …and so are the readings added on 15 December 2026: a date typed, "first"/"last" without "train", and "tonight" with a
    // daytime time on the 24-hour clock (the time not read).
    const kinds = /** @type {const} */ ([['a date typed', g => /^\d\d-\d\d$/.test(g.want.day)],
        ['"first" or "last" without "train"', g => /^(?:(?:the )?(?:first|last|earliest|latest)) (?!train)/i.test(g.ask.replace(/^(?:please|customer wants|I need|we need) /i, ''))],
        ['"tonight" with a daytime time', g => g.want.day === 'tonight' && g.want.time === null && /\d\d:\d\d|\d{4}|noon|midday|am\b/i.test(g.ask)]]);
    for (const [kind, has] of kinds) {
        const n = ASKED.filter(has).length;
        t.diagnostic(`${n} asked are ${kind}`);
        assert.ok(n >= 3, `only ${n} generated questions are ${kind}`);
    }
    // Said on every run: each reading that differs, excused only because the answer says what it did not read.
    t.diagnostic(`${excused.length} read differently, each saying what it did not read`);
    for (const line of excused.slice(0, 20)) t.diagnostic(line);
    assert.equal(wrong.length, 0, report(`of ${ASKED.length} generated questions are misread`, wrong, ['seed', 'clock', 'question', 'expected', 'got']));
});

test('generated questions: case, extra spaces and a trailing "?" or "." never change the reading', () => {
    /** @type {string[][]} */
    const wrong = [];
    ASKED.forEach((g, i) => {
        const base = shown(READINGS[i]);
        const rnd = mulberry32(g.seed * 7919 + i);
        const mixed = [...g.ask].map(c => (rnd() < 0.5 ? c.toUpperCase() : c.toLowerCase())).join('');
        const variants = /** @type {[string, string][]} */ ([
            ['UPPER', g.ask.toUpperCase()], ['lower', g.ask.toLowerCase()], ['MiXeD', mixed],
            ['spaces', `  ${g.ask.replace(/ /g, '   ')}  `], ['?', `${g.ask}?`], ['.', `${g.ask}.`], ['!', `${g.ask}!`],
        ]);
        // Two of the seven a question, in turn, so the run stays short and every kind is asked often.
        for (const [how, ask] of variants.filter((_, k) => (k + i) % 7 < 2)) {
            const got = shown(read(ask, g.clock));
            // Unread words are said back as typed, so compare them in one case.
            if (got.toLowerCase() !== base.toLowerCase()) wrong.push([String(g.seed), how, `“${g.ask}”`, base, got]);
        }
    });
    assert.equal(wrong.length, 0, report('variants read differently', wrong, ['seed', 'variant', 'question', 'reading', 'variant reads']));
});

test('generated questions: a time read is a real HH:MM, and the same words on the same clock give the same time', () => {
    /** @type {string[][]} */
    const wrong = [];
    /** @type {Map<string, Map<string, string>>} */
    const seen = new Map();
    ASKED.forEach((g, i) => {
        const { q } = READINGS[i];
        if (q.time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(q.time)) wrong.push([String(g.seed), `“${g.ask}”`, 'not a real HH:MM', q.time]);
        if (!g.timeKey || q.time === null) return;
        const times = seen.get(g.timeKey) ?? new Map();
        times.set(q.time, g.ask);
        seen.set(g.timeKey, times);
    });
    for (const [key, times] of seen) {
        if (times.size > 1) wrong.push(['', [...times.values()].map(a => `“${a}”`).join(' / '), `the same words (${key})`, [...times.keys()].join(' ≠ ')]);
    }
    assert.equal(wrong.length, 0, report('times are not stable', wrong, ['seed', 'question', 'check', 'got']));
});

test('generated questions: asked again through a station chip, the reading is kept', () => {
    /** @param {ReturnType<typeof read>} r */
    const key = ({ q }) => [q.time, q.cue === 'guess' ? 'after' : q.cue, q.dir, q.day, q.last, q.first, q.either, q.unclear, q.half].join(' | ');
    /** @type {string[][]} */
    const wrong = [];
    ASKED.forEach((g, i) => {
        const r = READINGS[i];
        // The chips the page offers: each station of a town, or the station found.
        const codes = r.found?.which ?? (r.found?.crs ? [r.found.crs] : []);
        for (const crs of codes) {
            const chip = questionText(STATIONS[crs], r.q);
            const again = read(chip, g.clock);
            if (key(again) !== key(r) || again.found?.crs !== crs) {
                wrong.push([String(g.seed), `“${g.ask}”`, `“${chip}”`, `${crs} ${key(r)}`, `${again.found?.crs ?? again.q.place} ${key(again)}`]);
            }
        }
    });
    assert.equal(wrong.length, 0, report('questions change through a chip', wrong, ['seed', 'question', 'chip writes', 'reading', 'then']));
});
