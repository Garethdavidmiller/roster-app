// @ts-check
/**
 * trains-service-day.js — WHAT A TIMETABLED DEPARTURE IS, decided ONCE for every card on the Trains page.
 *
 * An outside review of v29.65 (17 Dec 2026) found each card deciding for itself, each reasonably, and the page then
 * contradicting itself: the 00:01 to Oxford was "in 2 min" at 23:59 on New Year's Eve and "Usual" at 00:00 on New
 * Year's Day — the same train, a minute apart — and at 00:00 on Good Friday Next out called it a reference time while
 * Find a train gave it as the next scheduled train with no word of the holiday. The decision lives here, and every
 * card asks it:
 *
 *   · THE RAILWAY DAY a train is filed under (the books', and `railwayToday`'s): 00:00–02:59 is the evening before's.
 *   · THE DATE IT LEAVES ON (`departsOn`): the calendar day after its railway day for a time before 03:00
 *     (`RAILWAY_DAY_START_HOUR`), as `christmasTrain` (trains-journey.js) already reads it for Christmas Day.
 *   · WHETHER ITS TIME IS ONLY A REFERENCE (`referenceOf`): the books hold an ordinary day's trains for a holiday
 *     (`holidayOf`), so a train filed under a holiday, OR leaving on one, is an ordinary day's time kept for reference
 *     — never counted down, never called "Scheduled" — and the holiday is named beside it. Christmas Day is never one:
 *     no Chiltern train runs, and such a train is not offered at all (`christmasTrain`).
 *
 * What each card SAYS of that decision stays the card's (the words differ by design: a row says "Usual", a journey's
 * answer leads with `holidayNote`); WHICH trains it says it of does not.
 */
import { isBankHoliday } from './roster-data.js';
import { inSmallHours } from './trains-change.js';
import { addDays } from './trains-journey.js';

/**
 * The day a date is when the books hold an ordinary day's trains for it that may not run: 'Christmas Day',
 * 'Boxing Day', 'New Year’s Day' or another of England's bank holidays, else null. The bank holidays are the roster's
 * own list (`isBankHoliday`, roster-data.js), worked out for any year — Easter, the May and August Mondays and the
 * Christmas and New Year substitutes — so a new issue of the timetable can never miss one (Trains check, 18 Dec 2026: a
 * second list, typed by hand into the timetable data, had to be checked with each issue). Each is named by where it
 * falls; a one-off the government adds is "a bank holiday". When Boxing Day 2026 fell on a Saturday its bank holiday was
 * Monday 28 December, and that Monday's answer had read as an ordinary Monday's "Scheduled" trains.
 * @param {Date} date @returns {string|null}
 */
export function holidayOf(date) {
    const m = date.getMonth(), d = date.getDate(), weekday = date.getDay();
    if (m === 11 && d === 25) return 'Christmas Day';
    if (m === 11 && d === 26) return 'Boxing Day';
    if (m === 0 && d === 1) return 'New Year’s Day';
    if (!isBankHoliday(date)) return null;
    const monday = weekday === 1;
    return m === 11 ? 'the Christmas bank holiday'
        : m === 0 ? 'the New Year bank holiday'
        : (m === 2 || m === 3) && weekday === 5 ? 'Good Friday'
        : (m === 2 || m === 3) && monday ? 'Easter Monday'
        : m === 4 && monday && d <= 7 ? 'the early May bank holiday'
        : m === 4 && monday && d >= 25 ? 'the spring bank holiday'
        : m === 7 && monday && d >= 25 ? 'the summer bank holiday'
        : 'a bank holiday';
}

/**
 * The calendar date a train leaves on: its railway day's, or the day after for a time before 03:00. A time not known
 * (`null`, coming back) is taken as the railway day's own, as `christmasTrain` takes it.
 * @param {Date} railDate  the railway day it is filed under
 * @param {string|null} dep  'HH:MM'
 * @returns {Date}
 */
export const departsOn = (railDate, dep) =>
    dep && inSmallHours(dep) ? addDays(railDate, 1) : addDays(railDate, 0);

/**
 * The holiday a departure's time only stands in for — the railway day's own, else the day it leaves on — or null for
 * a time the books can be read for. Christmas Day is never the answer: its trains are not offered (the header).
 * @param {Date} railDate  the railway day it is filed under
 * @param {string|null} dep  'HH:MM'
 * @returns {string|null}
 */
export function referenceOf(railDate, dep) {
    const filed = holidayOf(railDate), leaves = holidayOf(departsOn(railDate, dep));
    if (filed === 'Christmas Day' || leaves === 'Christmas Day') return null;
    return filed ?? leaves;
}
