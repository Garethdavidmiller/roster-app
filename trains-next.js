// @ts-check
/**
 * trains-next.js — "Next out": the next trains to leave London Marylebone, from the clock, for the front of the Trains page
 * (ROADMAP.md → "Trains page — what comes after the preview", B; built 13 Dec 2026 as option A — timetabled, and
 * says so, with live running handed to Realtime Trains).
 *
 * Pure: no DOM, no storage, no clock of its own — the page passes `now` (`londonNow`). The rules are the page's, not new
 * ones, so the card can never disagree with Find a train:
 *   · the RAILWAY day (`railwayToday`): 00:00–02:59 is the evening before's, so at 00:20 the 00:30 still shows;
 *   · the timetable that DATE runs on (`timetableOn`): today's books until 12 December, December's from the 13th, and
 *     nothing once both have ended (`DEC_VALID_UNTIL`) — an ended timetable's times are never offered as the next trains;
 *   · that date's trains only (`rowsOn`): a Monday never lists a Tuesday-to-Thursday train;
 *   · no train on Christmas Day (`christmasTrain`), and Christmas Eve's after-midnight trains with it;
 *   · a holiday's own trains are not in the books (`holidayOf`, trains-render-journey.js): TODAY's list still shows
 *     the ordinary day's, under the page's usual note, but the list never ROLLS ON into a holiday, where it would
 *     present an ordinary day's times as that day's.
 * When the day's trains run out the list carries on into the next railway day, each of those marked with its day
 * ("Tomorrow", or the date), so a late turn sees the morning's first trains rather than an empty card.
 *
 * ── TWO DATES, ONE ANSWER: IS THIS A COUNTDOWN OR A REFERENCE? (an outside review of v29.64, 17 Dec 2026) ──
 * Which trains to list is the RAILWAY day's; what day it IS, to the colleague reading the clock, is the CALENDAR day's.
 * Between midnight and 03:00 the two differ, and each way round was wrong: at 00:00 on New Year's Day the card counted
 * down "in 1 min" to the evening before's last trains and, under them, said New Year's Day's trains were not on the page;
 * at 00:00 on 2 January it still called the day New Year's Day. So `nextOut` answers once, for the card, in `reference`:
 * the holiday the railway day's times only stand in for — the railway day's own, else the calendar day's — and the card
 * counts down to no train of today's while it is set. Christmas Day is never one: it lists no trains at all.
 */
import { railwayToday, serviceMinutes } from './trains-change.js';
import { addDays, christmasTrain, dayKindOf, dayWord, isoDate, rowsOn, timetableOn } from './trains-journey.js';
import { DAY_NAMES, formatClock, formatDayMonth } from './date-format.js';
import { parseStops } from './trains-stations.js';
import { trainRoute } from './trains-routes.js';

/** How many trains the card shows, and the most "Show more" adds. */
export const NEXT_COUNT = 6;

/**
 * How many railway days the list may run across: today and the two after. With the real books one more day is always
 * enough — the last trains leave after midnight and the first before six, so twelve trains never span a whole day —
 * and the third is the margin, never a search to the end of the books.
 */
const DAYS_LOOKED_AHEAD = 3;

/** @typedef {import('./trains-data.js').TrainRow} TrainRow */
/**
 * @typedef {object} NextTrain
 * @property {string} dep        when it leaves Marylebone, 'HH:MM'
 * @property {string} to         where it ends, a station code
 * @property {import('./trains-routes.js').RouteKey} route
 * @property {number} inMinutes  minutes from now until it leaves
 * @property {string|null} day  null: the railway day now running; else 'Tomorrow', 'Today' (after midnight) or 'Sat 26 Dec'
 * @property {string} date  the railway day it runs on, 'YYYY-MM-DD' — what identifies it, with `dep` and `to`, while `day`,
 *   the words, change under it: "Tomorrow" becomes "Today" at midnight (an outside review, 14 Dec 2026)
 * @property {ReadonlyArray<{ crs: string, time: string }>} stops  every stop after Marylebone
 */

/**
 * The next `count` trains out of Marylebone from `now`.
 * @param {Date} now  London's clock (`londonNow`)
 * @param {{ timetables: any, dates: import('./trains-journey.js').TimetableDates, count?: number,
 *   holidayOf?: (date: Date) => string|null }} opts  `holidayOf` names a date the books do not cover (trains-render-journey.js)
 * @returns {{ trains: NextTrain[], ended: boolean, christmas: boolean, festive: boolean, kind: 'SX'|'SO'|'SU',
 *   holiday: string|null, calendarHoliday: string|null, reference: string|null, stoppedAt: string|null,
 *   stoppedToday: boolean, booksEnd: boolean }}
 *   holiday: the railway day's; calendarHoliday: the calendar day's (`now`'s own date); reference: the holiday the railway
 *   day's trains are only reference times for — no countdown while it is set (the header); stoppedAt: the holiday the list
 *   stopped short of; stoppedToday: that holiday is the calendar day already — after midnight, the rows before it are
 *   the evening before's last trains, leaving on it; booksEnd: the list stopped where the timetables on the page end
 */
export function nextOut(now, { timetables, dates, count = NEXT_COUNT, holidayOf = () => null }) {
    const today = railwayToday(now);
    const from = serviceMinutes(formatClock(now));
    const first = timetableOn(today, dates);
    /** @type {NextTrain[]} */
    const trains = [];
    let christmas = false;
    /** @type {string|null} */ let stoppedAt = null;
    let stoppedToday = false;
    let booksEnd = false;
    for (let k = 0; k < DAYS_LOOKED_AHEAD && trains.length < count; k++) {
        const date = addDays(today, k);
        const tt = timetableOn(date, dates);
        // A later day past the books: the list stops there and says so, rather than simply running short.
        if (tt.ended) { booksEnd = k > 0; break; }
        const holiday = k > 0 ? holidayOf(date) : null;
        if (holiday) { stoppedAt = holiday; stoppedToday = isoDate(date) === isoDate(now); break; }
        const rows = /** @type {TrainRow[]} */ (rowsOn(timetables[tt.side][dayKindOf(date)].dep, date))
            .filter(r => { const out = christmasTrain(date, r[0]); christmas ||= out && k === 0; return !out; })
            .map(r => /** @type {[number, TrainRow]} */ ([serviceMinutes(r[0]) + k * 1440, r]))
            .filter(([m]) => m >= from)
            .sort((a, b) => a[0] - b[0]);
        for (const [m, r] of rows) {
            if (trains.length >= count) break;
            trains.push({ dep: r[0], to: r[1], route: trainRoute(r[1], r[2]), inMinutes: m - from,
                day: k === 0 ? null : dayLabel(date, now), date: isoDate(date), stops: parseStops(r) });
        }
    }
    const holiday = holidayOf(today), calendarHoliday = holidayOf(now);
    const reference = holiday === 'Christmas Day' || calendarHoliday === 'Christmas Day' ? null : holiday ?? calendarHoliday;
    return { trains, ended: first.ended, christmas, festive: first.festive, kind: dayKindOf(today),
        holiday, calendarHoliday, reference, stoppedAt, stoppedToday, booksEnd };
}

/**
 * A later railway day as the list marks it: "Tomorrow", "Today" (asked after midnight), else "Sat 26 Dec" — the app's
 * own day and month names (date-format.js).
 * @param {Date} date @param {Date} now
 * @returns {string}
 */
function dayLabel(date, now) {
    const w = dayWord(date, now);
    return w === 'tomorrow' ? 'Tomorrow' : w === 'today' ? 'Today' : `${DAY_NAMES[date.getDay()]} ${formatDayMonth(date)}`;
}

/**
 * How long until a train leaves, as a colleague says it: "Now", "in 4 min", "in 1 h 05".
 * @param {number} minutes
 * @returns {string}
 */
export function countdownWords(minutes) {
    if (minutes <= 0) return 'Now';
    if (minutes < 60) return `in ${minutes} min`;
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return m ? `in ${h} h ${String(m).padStart(2, '0')}` : `in ${h} h`;
}
