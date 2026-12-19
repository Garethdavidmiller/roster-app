// @ts-check
/**
 * trains-questions.mjs — the questions people type into Trains → Find a train, and what each one means.
 * DATA ONLY: test/trains-questions.test.mjs reads every line through the page's own reader (`parseQuestion` in
 * trains-question.js) and fails, with a table, on any line it reads differently.
 *
 * ── WHY THIS FILE EXISTS ───────────────────────────────────────────────────────────────────────
 *
 * The same fault came back three times: "by" (v27.65), "before" (v27.69), then "departing before" (v27.71). Each fix
 * for one way of asking could quietly change another, because the ways of asking were spread across many small tests.
 * Here they are in one list, so a change to how the box reads a question is checked against EVERY question at once.
 * A wrong train told to a passenger is the worst thing this page can do.
 *
 * ── HOW TO ADD A QUESTION (no code: copy a line and change it) ─────────────────────────────────
 *
 * Colleagues' real questions are the best source: what somebody actually typed at the barrier, word for word,
 * slips and all. Add one line to the list below, in the section it fits:
 *
 *     { ask: 'Aylesbury by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
 *
 *   ask    what was typed, exactly.
 *   place  the station it should find, by its three-letter code ('AYS' is Aylesbury, 'HWY' High Wycombe; the
 *          Stations tab shows every code). Where the box should NOT find a station, the words it keeps instead,
 *          as typed ('Marylebone', or '' for a time alone).
 *   dir    'out' — a train leaving London Marylebone for the place; 'in' — a train from the place to Marylebone.
 *   cue    what the time means:
 *            'after'   the train leaves at that time or later ("after 17:15");
 *            'by'      the train must GET THERE by then ("by 17:15", "arriving 17:15");
 *            'leaveBy' the train must LEAVE by then ("leaving before 17:15");
 *            'arriveAfter' the train GETS THERE at that time or later ("arriving after 17:15");
 *            'guess'   no word said which, so it is read as 'after' and the answer says it guessed;
 *            ''        no time was typed.
 *   time   the time, as 'HH:MM' on the 24-hour clock, or null where none was typed or the box cannot read it.
 *
 * And, only where they apply:
 *   either: true    a bare "before", "until" or "till": answered as arriving by, with "leave by" offered as well.
 *   unclear: '…'    two readings that may give different trains, so the box ASKS which: 'firstOrBy' ("first train to
 *                   Aylesbury by 9am"), 'leaveOrArrive' ("get to Aylesbury from 5pm") or 'leaveOrBy' ("get to
 *                   Aylesbury from London 5pm"). `cue` is the reading kept.
 *   last: true      "last train to …": the day's last train, then the ones before it.
 *   day: 'tomorrow' the day the question names — 'today', 'tonight', 'tomorrow', a weekday ('saturday') or a date typed,
 *                   'MM-DD' ('YYYY-MM-DD' with a year) — answered for that date (Monday 30 November's tomorrow is Tuesday
 *                   1 December, its Saturday the 5th).
 *   asked: '14:00'  the clock when it was asked, where the reading turns on it ("5.15" is the next 5.15 to come: 17:15
 *                   at 14:00, 05:15 at 04:00). Every other line is read at 12:00.
 *   which: 'BCS BIT'  a town with more than one station ("bicester"): no station is chosen, and these are offered to
 *                   choose from, in this order — the same on every timetable.
 *   offers: 'AYS'   no station is found, and this is the first one "Did you mean" offers.
 *   unused: '…'     the words after the station the box does not read (the answer says so).
 *   first: '16:11'  the first train the page's answer gives on Monday 30 November 2026 at the line's clock — with no
 *                   time typed, the next train from then — or 'none' when no train that day fits. Only on a few lines: a
 *                   timetable change would otherwise break many lines at once.
 *   known: 'wrong'  TODAY'S reading, recorded as it is, which looks wrong for a passenger: for the owner to decide.
 *   known: 'gap'    the box does not understand it, and says so — no wrong train, but no answer either.
 *   note: '…'       why the line is here, in a few words.
 *
 * If the box reads a new question wrongly, add it with the reading it SHOULD have: the test then fails until the
 * reader is fixed. If it is not to be fixed yet, write today's reading and `known: 'wrong'`, so the list says so.
 *
 * Where the lines came from (30 November 2026): every question test/trains-journey.test.mjs and e2e/trains.spec.js
 * ask, the reviewers' questions of the week (v27.65–v27.71), and questions a booking-office colleague might type.
 */

/**
 * @typedef {object} TrainQuestion
 * @property {string} ask
 * @property {string} place
 * @property {'out'|'in'} dir
 * @property {'after'|'arriveAfter'|'by'|'leaveBy'|'guess'|''} cue
 * @property {string|null} time
 * @property {true} [either]
 * @property {'firstOrBy'|'leaveOrArrive'|'leaveOrBy'} [unclear]
 * @property {true} [last]
 * @property {string} [day]
 * @property {string} [asked]
 * @property {string} [which]
 * @property {string} [offers]
 * @property {string} [unused]
 * @property {string} [first]
 * @property {'wrong'|'gap'} [known]
 * @property {string} [note]
 */

/** @type {readonly TrainQuestion[]} */
export const QUESTIONS = Object.freeze([
    // ── Leaving Marylebone at or after a time: "after", "from", "onwards", "the 17:15 to" ──
    { ask: 'Aylesbury, after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', first: '17:30', note: 'the owner\'s example' },
    { ask: 'Aylesbury after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', first: '17:30' },
    { ask: 'after 17:15 Aylesbury', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury after 08:00', place: 'AYS', dir: 'out', cue: 'after', time: '08:00' },
    { ask: 'Aylesbury, after 08:00', place: 'AYS', dir: 'out', cue: 'after', time: '08:00' },
    { ask: 'Aylesbury, after 02:00', place: 'AYS', dir: 'out', cue: 'after', time: '02:00', first: 'none', note: 'the railway day runs from 03:00, so 02:00 is the end of it: none left that day' },
    { ask: 'Amersham after 17:00', place: 'AMR', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Banbury after 23:30', place: 'BAN', dir: 'out', cue: 'after', time: '23:30', first: '00:05', note: 'after midnight is still the same railway day' },
    { ask: 'Banbury after 23:59', place: 'BAN', dir: 'out', cue: 'after', time: '23:59' },
    { ask: 'Chalfont and Latimer, from 0800', place: 'CFO', dir: 'out', cue: 'after', time: '08:00', note: '"from" before a TIME is the time, not where the train comes from' },
    { ask: 'Chalfont & Latimer from 0800', place: 'CFO', dir: 'out', cue: 'after', time: '08:00', first: '08:27' },
    { ask: 'Aylesbury from 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Aylesbury 17:15 onwards', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury 5pm onwards', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Aylesbury from 5pm onwards', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'High Wycombe 17:15 onwards', place: 'HWY', dir: 'out', cue: 'after', time: '17:15' },
    { ask: '17:15 to Gerrards Cross', place: 'GER', dir: 'out', cue: 'after', time: '17:15', note: 'a train named by the time it leaves' },
    { ask: 'the 17:15 to Banbury', place: 'BAN', dir: 'out', cue: 'after', time: '17:15', first: '17:37' },
    { ask: 'the 17:37 to Banbury', place: 'BAN', dir: 'out', cue: 'after', time: '17:37' },
    { ask: 'the 5.37pm to Banbury', place: 'BAN', dir: 'out', cue: 'after', time: '17:37' },
    { ask: 'after 5 pm to wycombe', place: 'HWY', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'to Harrow on the Hill at 9am', place: 'HOH', dir: 'out', cue: 'guess', time: '09:00', note: 'the place keeps the words inside it' },
    { ask: 'Haddenham & Thame Parkway, after 17:45', place: 'HDM', dir: 'out', cue: 'after', time: '17:45' },
    { ask: 'Aylesbury, leaving 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: 'leaving AT a time is the time it leaves' },
    { ask: 'Aylesbury departing 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury depart 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury leave at 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'going to Aylesbury after 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'towards Aylesbury after 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Aylesbury after 17:15 please', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'please Aylesbury after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Marylebone to Aylesbury after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Marylebone 17:15 to Aylesbury', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', first: '17:30', note: 'Marylebone named first: still the way out' },
    { ask: 'Marylebone, after 17:15, to Aylesbury', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Marylebone from 17:15 to Aylesbury', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: '"from" before a time is the time\'s' },
    { ask: 'to Aylesbury from Marylebone after 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Aylesbury from Marylebone after 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'MYB to Beaconsfield after 17:00', place: 'BCF', dir: 'out', cue: 'after', time: '17:00' },

    // ── No word says what the time is: read as leaving at or after, and the answer says it guessed ──
    { ask: 'Aylesbury 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', first: '17:30' },
    { ask: 'Aylesbury at 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury around 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury around 5pm', place: 'AYS', dir: 'out', cue: 'guess', time: '17:00' },
    { ask: 'Aylesbury about 17:00', place: 'AYS', dir: 'out', cue: 'guess', time: '17:00' },
    { ask: 'aylesbury 5.15pm', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', note: 'a name run into its time is split' },
    { ask: 'aylesbury5.15pm', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury noon', place: 'AYS', dir: 'out', cue: 'guess', time: '12:00' },
    { ask: 'Banbury noon', place: 'BAN', dir: 'out', cue: 'guess', time: '12:00' },
    { ask: 'Aylesbury midday', place: 'AYS', dir: 'out', cue: 'guess', time: '12:00' },
    { ask: 'Aylesbury 12 noon', place: 'AYS', dir: 'out', cue: 'guess', time: '12:00' },
    { ask: 'Aylesbury 12pm', place: 'AYS', dir: 'out', cue: 'guess', time: '12:00' },
    { ask: 'Aylesbury 12am', place: 'AYS', dir: 'out', cue: 'guess', time: '00:00', note: '12am is midnight' },
    { ask: 'Aylesbury 3 noon', place: 'AYS', dir: 'out', cue: 'guess', time: null, note: 'a figure that is not 12 with noon: no time, never a guess' },
    { ask: 'train to Aylesbury at 5pm', place: 'AYS', dir: 'out', cue: 'guess', time: '17:00' },
    { ask: 'London to Aylesbury 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Amersham 9:00', place: 'AMR', dir: 'out', cue: 'guess', time: '09:00' },
    { ask: 'Amersham 0900', place: 'AMR', dir: 'out', cue: 'guess', time: '09:00' },
    { ask: 'Amersham 900', place: 'AMR', dir: 'out', cue: 'guess', time: '09:00' },
    { ask: 'Amersham 09.00', place: 'AMR', dir: 'out', cue: 'guess', time: '09:00' },
    { ask: 'Amersham 9.00am', place: 'AMR', dir: 'out', cue: 'guess', time: '09:00' },
    { ask: 'Amersham 21:00', place: 'AMR', dir: 'out', cue: 'guess', time: '21:00' },
    { ask: 'Amersham 9 pm', place: 'AMR', dir: 'out', cue: 'guess', time: '21:00' },
    { ask: 'Amersham 9pm', place: 'AMR', dir: 'out', cue: 'guess', time: '21:00' },
    { ask: 'Amersham at 9pm', place: 'AMR', dir: 'out', cue: 'guess', time: '21:00' },
    { ask: 'Amersham at 00:30', place: 'AMR', dir: 'out', cue: 'guess', time: '00:30', first: 'none' },
    { ask: 'Aylesbury 1715', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury 17.15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury 17 15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury 5:15pm', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury 5.15 p.m.', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury 5 pm', place: 'AYS', dir: 'out', cue: 'guess', time: '17:00' },
    { ask: 'Banbury 17.37', place: 'BAN', dir: 'out', cue: 'guess', time: '17:37' },
    { ask: 'Banbury 5:37 pm', place: 'BAN', dir: 'out', cue: 'guess', time: '17:37' },
    { ask: 'hw 17:30', place: 'HWY', dir: 'out', cue: 'guess', time: '17:30' },
    { ask: 'Aylesbury 17:15 or later', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: '"or later" is leaving then or later' },
    { ask: 'Aylesbury 9am or earlier', place: 'AYS', dir: 'out', cue: 'by', time: '09:00', either: true, note: 'was answered "09:00 or later", the opposite: a deadline, both ways offered' },

    // ── Must ARRIVE by the time: "by", "arriving", "reach", "get to", "be in", "no later than" ──
    { ask: 'Aylesbury by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', first: '16:11', note: 'the reported question: never the 17:30 that arrives 18:21' },
    { ask: 'by 17:15 Aylesbury', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury, arriving by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'arrive Aylesbury by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury arrive by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'arrive by 17:15 Aylesbury', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury arriving 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'arriving Aylesbury at 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury arrive 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury arrival 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury arrival by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury reaching by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury reach 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury arriving before 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', note: 'an arrival word says which: no choice offered' },

    // ── Must ARRIVE at the time or later: "arriving after", "get to … after" (external review, 3 Dec 2026) ──
    { ask: 'Aylesbury arriving after 17:15', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:15', first: '16:41', note: 'the 16:41 gets there at 17:40: was the 17:30, by when it LEAVES' },
    { ask: 'arriving Aylesbury after 17:15', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:15', first: '16:41' },
    { ask: 'get to Aylesbury after 5pm', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:00' },
    { ask: 'from Aylesbury arriving Marylebone after 9am', place: 'AYS', dir: 'in', cue: 'arriveAfter', time: '09:00' },
    { ask: 'leaving Aylesbury after 17:15', place: 'AYS', dir: 'in', cue: 'after', time: '17:15', note: 'a leaving word: the time it leaves, as before' },
    { ask: 'be in Aylesbury by 5.15pm', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'get there by 17:15 Aylesbury', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'get to Aylesbury at 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'get to Aylesbury by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'getting to Aylesbury by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'get to Aylesbury before 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'be in Aylesbury for 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'be at Aylesbury 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'be at Aylesbury by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury no later than 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', note: '"no later than" is "by"' },
    { ask: 'Aylesbury, not later than 5.15pm', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury by 09:00', place: 'AYS', dir: 'out', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury by 01:30', place: 'AYS', dir: 'out', cue: 'by', time: '01:30', first: '00:10' },
    { ask: 'Aylesbury by 05:00', place: 'AYS', dir: 'out', cue: 'by', time: '05:00', first: 'none', note: 'no train gets there by 05:00: none that day' },
    { ask: 'AYS by 18:00', place: 'AYS', dir: 'out', cue: 'by', time: '18:00' },
    { ask: 'Marylebone to Aylesbury by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Bicester Village by 11am', place: 'BIT', dir: 'out', cue: 'by', time: '11:00' },
    { ask: 'Haddenham & Thame Parkway by 8am', place: 'HDM', dir: 'out', cue: 'by', time: '08:00' },
    { ask: 'oxford pkwy by 9am', place: 'OXP', dir: 'out', cue: 'by', time: '09:00' },
    { ask: 'Wendover by 18:00', place: 'WND', dir: 'out', cue: 'by', time: '18:00' },
    { ask: 'leaving London arriving Aylesbury by 9am', place: 'AYS', dir: 'out', cue: 'by', time: '09:00', note: 'leaving London is still the way out, and the arrival word decides' },

    // ── Must LEAVE by the time: "leaving", "departing", "leave", "depart" with "before", "by", "until", "till" ──
    { ask: 'Marylebone to Aylesbury departing before 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15', first: '17:11', note: 'external review, v27.70: the 17:11, never the 16:11' },
    { ask: 'Aylesbury leaving before 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15', first: '17:11' },
    { ask: 'Aylesbury, leaving by 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15', note: 'what the "Leave by" chip writes' },
    { ask: 'Aylesbury leaving by 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'Aylesbury leaving by 09:00', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '09:00' },
    { ask: 'Aylesbury depart until 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'Aylesbury, leave by 5.15pm', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'leaving before 17:15 to Aylesbury', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'leaving Marylebone before 17:15 to Aylesbury', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'Aylesbury departs till 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'leave by 17:15 Aylesbury', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'Aylesbury, departing no later than 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'Aylesbury leaving no later than 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'Aylesbury leaving London before 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'leaving London before 17:15 Aylesbury', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'aylsbury leaving before 17:15', place: 'aylsbury', dir: 'out', cue: 'leaveBy', time: '17:15', offers: 'AYS', note: 'a slip in the name: not found, the closest offered' },
    { ask: 'Bicester Village leaving before 18:00', place: 'BIT', dir: 'out', cue: 'leaveBy', time: '18:00' },
    { ask: 'Wembley Stadium leaving before 22:00', place: 'WCX', dir: 'out', cue: 'leaveBy', time: '22:00' },

    // ── A bare "before", "until" or "till": answered as arriving by, and both readings offered ──
    { ask: 'Aylesbury before 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', either: true, first: '16:11', note: 'external review, v27.70: either reading; arrive first' },
    { ask: 'before 17:15 Aylesbury', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', either: true },
    { ask: 'Aylesbury until 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', either: true },
    { ask: 'Aylesbury till 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', either: true },
    { ask: 'Aylesbury, before 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', either: true, note: 'what a station chip writes back for a bare "before"' },
    { ask: 'aylsbury before 17:15', place: 'aylsbury', dir: 'out', cue: 'by', time: '17:15', either: true, offers: 'AYS' },
    { ask: 'Aylesbury until midnight', place: 'AYS', dir: 'out', cue: 'by', time: '00:00', either: true },
    { ask: 'Bicester Village before 11:00', place: 'BIT', dir: 'out', cue: 'by', time: '11:00', either: true },
    { ask: 'Seer Green before 7am', place: 'SRG', dir: 'out', cue: 'by', time: '07:00', either: true },
    { ask: 'Seer Green, until 7am', place: 'SRG', dir: 'out', cue: 'by', time: '07:00', either: true },
    { ask: 'Seer Green, till 7.00am', place: 'SRG', dir: 'out', cue: 'by', time: '07:00', either: true },

    // ── Coming BACK to Marylebone: "from" or "leaving" opening the place, "to Marylebone" or "to London" after it ──
    { ask: 'from Aylesbury at 17:15', place: 'AYS', dir: 'in', cue: 'guess', time: '17:15', first: '17:45', note: 'the reported question: never the 17:30 out' },
    { ask: 'From Aylesbury at 17:15', place: 'AYS', dir: 'in', cue: 'guess', time: '17:15' },
    { ask: 'from Aylesbury', place: 'AYS', dir: 'in', cue: '', time: null, first: '12:15' },
    { ask: 'from Aylesbury after 17:15', place: 'AYS', dir: 'in', cue: 'after', time: '17:15' },
    { ask: 'from Aylesbury, after 17:15', place: 'AYS', dir: 'in', cue: 'after', time: '17:15', note: 'what a station chip writes back for "from aylsbury 17:15"' },
    { ask: 'from aylsbury after 17:15', place: 'aylsbury', dir: 'in', cue: 'after', time: '17:15', offers: 'AYS' },
    { ask: 'from aylsbury 17:15', place: 'aylsbury', dir: 'in', cue: 'guess', time: '17:15', offers: 'AYS' },
    { ask: 'from aylsbury', place: 'aylsbury', dir: 'in', cue: '', time: null, offers: 'AYS' },
    { ask: 'from Aylesbury after 23:59', place: 'AYS', dir: 'in', cue: 'after', time: '23:59', first: 'none' },
    { ask: 'from Aylesbury, arriving by 17:15', place: 'AYS', dir: 'in', cue: 'by', time: '17:15' },
    { ask: 'from Aylesbury by 17:15', place: 'AYS', dir: 'in', cue: 'by', time: '17:15' },
    { ask: 'from Aylesbury by 09:00', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'from Aylesbury, arriving by 09:00', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', note: 'what the "Arrive by" chip writes, coming back' },
    { ask: 'from Aylesbury, leaving by 09:00', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00', note: 'what the "Leave by" chip writes, coming back' },
    { ask: 'from Aylesbury leaving before 9am', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00', first: '08:44', note: 'the last to leave Aylesbury by 09:00' },
    { ask: 'from Aylesbury leaving by 9am', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00' },
    { ask: 'from aylsbury departing by 9am', place: 'aylsbury', dir: 'in', cue: 'leaveBy', time: '09:00', offers: 'AYS' },
    { ask: 'leaving Aylesbury before 9am', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00' },
    { ask: 'leaving Aylesbury by 9am', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00' },
    { ask: 'Aylesbury to London leaving before 9am', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00' },
    { ask: 'from Aylesbury before 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', either: true },
    { ask: 'from Aylesbury till 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', either: true },
    { ask: 'leaving Aylesbury at 17:15', place: 'AYS', dir: 'in', cue: 'after', time: '17:15', note: 'leaving a place, at a time: coming back, leaving then or later — was a guess (owner, 15 Dec 2026)' },
    { ask: 'coming back from Aylesbury after 17:15', place: 'AYS', dir: 'in', cue: 'after', time: '17:15' },
    { ask: 'coming from Aylesbury after 17:00', place: 'AYS', dir: 'in', cue: 'after', time: '17:00' },
    { ask: 'coming back from Aylesbury by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'back from Aylesbury after 6pm', place: 'AYS', dir: 'in', cue: 'after', time: '18:00' },
    { ask: 'from Amersham after 17:00', place: 'AMR', dir: 'in', cue: 'after', time: '17:00' },
    { ask: 'from High Wycombe after 17:00', place: 'HWY', dir: 'in', cue: 'after', time: '17:00' },
    { ask: 'from High Wycombe by 18:00', place: 'HWY', dir: 'in', cue: 'by', time: '18:00', first: '17:17' },
    { ask: 'from Beaconsfield leaving after 7am', place: 'BCF', dir: 'in', cue: 'after', time: '07:00' },
    { ask: 'from Oxford by 9am', place: 'OXF', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'first train from Oxford', place: 'OXF', dir: 'in', cue: '', time: null },
    { ask: 'from Bicester Village before 18:00', place: 'BIT', dir: 'in', cue: 'by', time: '18:00', either: true },
    { ask: 'from Bicester Village leaving before 18:00', place: 'BIT', dir: 'in', cue: 'leaveBy', time: '18:00' },
    { ask: 'from Wembley Stadium after 22:00', place: 'WCX', dir: 'in', cue: 'after', time: '22:00' },
    { ask: 'from Wembley Stadium leaving before 22:30', place: 'WCX', dir: 'in', cue: 'leaveBy', time: '22:30' },
    { ask: 'from Little Kimble by 8am', place: 'LTK', dir: 'in', cue: 'by', time: '08:00' },
    { ask: 'from Wycombe, from 07:30', place: 'HWY', dir: 'in', cue: 'after', time: '07:30' },
    { ask: 'from Princes Risborough 7.05am', place: 'PRR', dir: 'in', cue: 'guess', time: '07:05' },

    // ── The London end said in words: "to Marylebone", "arriving London", "get to London", "London from" ──
    { ask: 'Aylesbury to Marylebone', place: 'AYS', dir: 'in', cue: '', time: null },
    { ask: 'Aylesbury to Marylebone 17:15', place: 'AYS', dir: 'in', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury to Marylebone after 17:00', place: 'AYS', dir: 'in', cue: 'after', time: '17:00' },
    { ask: 'to Marylebone from Aylesbury after 17:00', place: 'AYS', dir: 'in', cue: 'after', time: '17:00' },
    { ask: 'Aylesbury to London by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'by London 9am leaving High Wycombe', place: 'HWY', dir: 'in', cue: 'by', time: '09:00', first: '07:58', note: 'a deadline word before the London end means arriving there (review, 30 Nov 2026)' },
    { ask: 'by Marylebone from Aylesbury 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', first: '07:58' },
    { ask: 'before Marylebone from Banbury 08:30', place: 'BAN', dir: 'in', cue: 'by', time: '08:30', first: '07:05' },
    { ask: 'from Aylesbury to London by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', first: '07:58' },
    { ask: 'Aylesbury arriving Marylebone by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', first: '07:58', note: 'was a train going OUT, leaving Marylebone by 09:00' },
    { ask: 'Aylesbury reaching Marylebone by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury in London by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury, arriving London 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury to Marylebone by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury get to Marylebone by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury arrive London Marylebone by 09:00', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Princes Risborough 7.05am arriving London', place: 'PRR', dir: 'in', cue: 'by', time: '07:05', unclear: 'leaveOrBy', first: '06:13', note: 'a time BEFORE "arriving": the 07:05 from there, or there by 07:05 — asked (owner, 15 Dec 2026); was arriving by' },
    { ask: 'Princes Risborough arriving London 7.05am', place: 'PRR', dir: 'in', cue: 'by', time: '07:05', first: '06:13', note: 'the time after "arriving London" says which: there by 07:05' },
    { ask: 'Princes Risborough to London 7.05am', place: 'PRR', dir: 'in', cue: 'guess', time: '07:05', note: 'no word says arrive: a guess, leaving Princes Risborough' },
    { ask: 'Princes Risborough 7.05am to London', place: 'PRR', dir: 'in', cue: 'guess', time: '07:05' },
    { ask: 'get to London at 9am from Aylesbury', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', first: '07:58', note: 'external review, v27.70: was a guess, the 09:18' },
    { ask: 'get to Marylebone for 9am from Aylesbury', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'be in London by 9am from Aylesbury', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'be at Marylebone for 9am from Aylesbury', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'from Aylesbury, get into London at 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury, be in London before 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury till 9:00 into Marylebone', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', either: true },
    { ask: 'Aylesbury before 9am to London', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', either: true, note: '"to London" says coming back; "before" alone still offers both' },
    { ask: 'London Marylebone from Banbury', place: 'BAN', dir: 'in', cue: '', time: null, first: '12:05', note: 'Marylebone named first, coming back' },
    { ask: 'London from Aylesbury', place: 'AYS', dir: 'in', cue: '', time: null },
    { ask: 'Banbury arriving Marylebone before 10:00', place: 'BAN', dir: 'in', cue: 'by', time: '10:00' },
    { ask: 'Banbury, arriving London before 10am', place: 'BAN', dir: 'in', cue: 'by', time: '10:00' },
    { ask: 'Gerrards Cross to Marylebone after 7am', place: 'GER', dir: 'in', cue: 'after', time: '07:00' },
    { ask: 'Gerrards Cross 0715 to Marylebone', place: 'GER', dir: 'in', cue: 'guess', time: '07:15' },
    { ask: 'Gerrards X to London arriving by 8.30am', place: 'GER', dir: 'in', cue: 'by', time: '08:30' },
    { ask: 'Beaconsfield into London by 8:30', place: 'BCF', dir: 'in', cue: 'by', time: '08:30' },
    { ask: 'Beaconsfield, be in London by 08:30', place: 'BCF', dir: 'in', cue: 'by', time: '08:30' },
    { ask: 'Beaconsfield to MYB by 8:30', place: 'BCF', dir: 'in', cue: 'by', time: '08:30' },
    { ask: 'High Wycombe to Marylebone arriving by 9am', place: 'HWY', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Oxford to Marylebone by 9am', place: 'OXF', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Oxford Parkway to London by 9:30am', place: 'OXP', dir: 'in', cue: 'by', time: '09:30' },
    { ask: 'Bicester Village to London after 16:00', place: 'BIT', dir: 'in', cue: 'after', time: '16:00' },
    { ask: 'Little Kimble to London by 8am', place: 'LTK', dir: 'in', cue: 'by', time: '08:00' },
    { ask: 'Saunderton to London 7am', place: 'SDR', dir: 'in', cue: 'guess', time: '07:00' },
    { ask: 'Wycombe from 0730 to London', place: 'HWY', dir: 'in', cue: 'after', time: '07:30' },
    { ask: 'from London Marylebone to High Wycombe', place: 'HWY', dir: 'out', cue: '', time: null, note: 'from London is the way out' },
    { ask: 'from London to Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'from MYB to Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'Marylebone', place: 'Marylebone', dir: 'out', cue: '', time: null, note: 'Marylebone alone stays the place, and the box says what it is' },

    // ── A station with no time: the next train from now (or the day's first, on another day) ──
    { ask: 'Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null, first: '12:57' },
    { ask: 'High Wycombe', place: 'HWY', dir: 'out', cue: '', time: null },
    { ask: 'Beaconsfield', place: 'BCF', dir: 'out', cue: '', time: null },
    { ask: 'Banbury', place: 'BAN', dir: 'out', cue: '', time: null },
    { ask: 'Haddenham & Thame Parkway', place: 'HDM', dir: 'out', cue: '', time: null },
    { ask: 'to Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'trains to Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'next train to Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'next train to Banbury please', place: 'BAN', dir: 'out', cue: '', time: null },
    { ask: 'first train to Oxford', place: 'OXF', dir: 'out', cue: '', time: null },
    { ask: 'Aylesbury next train', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'Aylesbury first train', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'Aylesbury please', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'arriving Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'Aylesbury arriving', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'HDM', place: 'HDM', dir: 'out', cue: '', time: null },

    // ── A time alone: the time lookup, not a journey ──
    { ask: '17:15', place: '', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: '1715', place: '', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: '5.15pm', place: '', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: '5.15 pm', place: '', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: '515', place: '', dir: 'out', cue: 'guess', time: '05:15' },
    { ask: '12am', place: '', dir: 'out', cue: 'guess', time: '00:00' },
    { ask: 'noon', place: '', dir: 'out', cue: 'guess', time: '12:00' },
    { ask: '5', place: '', dir: 'out', cue: 'guess', time: null, note: 'a bare hour is no time, never a guess' },
    { ask: '', place: '', dir: 'out', cue: '', time: null, note: 'nothing typed' },

    // ── A time the box cannot read: the station kept, and the answer says how to write the time ──
    { ask: 'aylesbury 25:00', place: 'AYS', dir: 'out', cue: 'guess', time: null },
    { ask: 'aylesbury 5', place: 'AYS', dir: 'out', cue: 'guess', time: null },
    { ask: 'Aylesbury at 5', place: 'AYS', dir: 'out', cue: 'guess', time: null },
    { ask: 'Aylesbury after 5', place: 'AYS', dir: 'out', cue: 'after', time: null },
    { ask: 'GER after 7', place: 'GER', dir: 'out', cue: 'after', time: null },
    { ask: 'Gerrards Cross for 9', place: 'GER', dir: 'out', cue: 'by', time: null, note: '"for" straight before a time is arriving by' },
    { ask: 'High Wycombe arriving 9', place: 'HWY', dir: 'out', cue: 'by', time: null },
    { ask: 'Warwick Parkway by 10', place: 'WRP', dir: 'out', cue: 'by', time: null },
    { ask: 'Gerrards Cross to London before 8', place: 'GER', dir: 'in', cue: 'by', time: null, either: true },
    { ask: 'High Wycombe to Marylebone arriving by 9', place: 'HWY', dir: 'in', cue: 'by', time: null },
    { ask: 'Amersham by 9 tomorrow', place: 'AMR', dir: 'out', cue: 'by', time: null, day: 'tomorrow' },
    { ask: 'Aylesbury arriving by 17:15 leaving after 16:00', place: 'AYS', dir: 'out', cue: 'by', time: null, note: 'two times: neither is read' },
    { ask: 'Aylesbury after 6pm and before 8pm', place: 'AYS', dir: 'out', cue: 'after', time: null },

    // ── Punctuation around a time: a question's end, brackets ──
    { ask: 'Aylesbury after 17:15?', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: 'was "Type a time like 17:15"' },
    { ask: 'Aylesbury after 17:15.', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury (after 17:15)', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury by 9am!', place: 'AYS', dir: 'out', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury?', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'what time is the next train to Aylesbury after 17:15?', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', unused: 'what time is', note: 'the words before the station are said not to be read (was no station found)' },
    // ── Words that change the question, read or said not to be (external review, 3 Dec 2026) ──
    { ask: 'direct train to Aylesbury after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', unused: 'direct', note: 'the station found, and "direct" said not to be read' },
    { ask: 'fastest train to Banbury', place: 'BAN', dir: 'out', cue: '', time: null, unused: 'fastest' },
    { ask: 'Aylesbury coming back 17:15', place: 'AYS', dir: 'in', cue: 'guess', time: '17:15', note: '"back" is a train to London: was a train going out' },
    { ask: 'Aylesbury back after 17:15', place: 'AYS', dir: 'in', cue: 'after', time: '17:15' },
    { ask: 'going back to Aylesbury after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: '"to" before the place says the way' },
    { ask: 'Aylesbury not after 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', note: 'was the trains after 17:15, the very ones ruled out' },

    // ── Station names as people type them: short forms, codes, initials, slips ──
    { ask: 'gerrards x after 17:15', place: 'GER', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'moor st after 15:30', place: 'BMO', dir: 'out', cue: 'after', time: '15:30' },
    { ask: 'wycombe after 5pm', place: 'HWY', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'bham moor st after 9am', place: 'BMO', dir: 'out', cue: 'after', time: '09:00' },
    { ask: 'brum after 10:00', place: 'brum', dir: 'out', cue: 'after', time: '10:00', which: 'BMO BSW', note: 'Birmingham has two stations: asked, never chosen' },
    { ask: 'w ruislip after 18:00', place: 'WRU', dir: 'out', cue: 'after', time: '18:00' },
    { ask: 'Ruislip after 18:00', place: 'Ruislip', which: 'SRU WRU', dir: 'out', cue: 'after', time: '18:00', note: 'a later word of two stations\' names: asked, never chosen (owner, 15 Dec 2026); was West Ruislip' },
    { ask: 'risborough after 4.30pm', place: 'risborough', which: 'MRS PRR', dir: 'out', cue: 'after', time: '16:30', note: 'Princes and Monks Risborough: asked (owner, 15 Dec 2026); was Princes Risborough, the busier' },
    { ask: 'princes risboro after 16:30', place: 'PRR', dir: 'out', cue: 'after', time: '16:30' },
    { ask: 'chalfont latimer after 8am', place: 'CFO', dir: 'out', cue: 'after', time: '08:00' },
    { ask: 'aylesb after 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Haddenham after 8am', place: 'HDM', dir: 'out', cue: 'after', time: '08:00' },
    { ask: 'Haddenham & Thame after 08:00', place: 'HDM', dir: 'out', cue: 'after', time: '08:00' },
    { ask: 'Haddenham and Thame after 8am', place: 'HDM', dir: 'out', cue: 'after', time: '08:00' },
    { ask: 'Harrow on the Hill after 10:00', place: 'HOH', dir: 'out', cue: 'after', time: '10:00' },
    { ask: 'Harrow-on-the-Hill after 10:00', place: 'HOH', dir: 'out', cue: 'after', time: '10:00' },
    { ask: 'harrow after 10:00', place: 'HOH', dir: 'out', cue: 'after', time: '10:00' },
    { ask: 'wembley after 19:00', place: 'WCX', dir: 'out', cue: 'after', time: '19:00' },
    { ask: 'gt missenden after 17:00', place: 'GMN', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Great Missenden after 17:00', place: 'GMN', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'bicester after 7pm', place: 'bicester', dir: 'out', cue: 'after', time: '19:00', which: 'BCS BIT', note: 'was Bicester Village, and Bicester North from 13 December: the busier of the two, which the timetable changes (owner, 1 Dec 2026)' },
    { ask: 'Bicester', place: 'Bicester', dir: 'out', cue: '', time: null, which: 'BCS BIT' },
    { ask: 'from bicester by 9am', place: 'bicester', dir: 'in', cue: 'by', time: '09:00', which: 'BCS BIT' },
    { ask: 'Birmingham after 10:00', place: 'Birmingham', dir: 'out', cue: 'after', time: '10:00', which: 'BMO BSW' },
    { ask: 'Birmingham Moor Street after 10:00', place: 'BMO', dir: 'out', cue: 'after', time: '10:00' },
    { ask: 'stratford after 10:00', place: 'stratford', dir: 'out', cue: 'after', time: '10:00', which: 'STY SAV', note: 'was Stratford Parkway, and Stratford-upon-Avon from 13 December' },
    { ask: 'sudbury after 10:00', place: 'sudbury', dir: 'out', cue: 'after', time: '10:00', which: 'SUD SDH' },
    { ask: 'bic after 7pm', place: 'bic', dir: 'out', cue: 'after', time: '19:00', which: 'BCS BIT', note: 'half the town\'s name, the same: it was the busier station' },
    { ask: 'ayl after 7pm', place: 'AYS', dir: 'out', cue: 'after', time: '19:00', note: 'half of Aylesbury, a station\'s whole name: the search\'s' },
    { ask: 'Bicester North after 7pm', place: 'BCS', dir: 'out', cue: 'after', time: '19:00' },
    { ask: 'leamington spa after 14:00', place: 'LMS', dir: 'out', cue: 'after', time: '14:00' },
    { ask: 'Kings Sutton after 1pm', place: 'KGS', dir: 'out', cue: 'after', time: '13:00' },
    { ask: 'Seer Green after 6pm', place: 'SRG', dir: 'out', cue: 'after', time: '18:00' },
    { ask: 'Little Kimble after 15:00', place: 'LTK', dir: 'out', cue: 'after', time: '15:00' },
    { ask: 'Monks Risborough after 17:00', place: 'MRS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Aylesbury Vale Parkway after 17:00', place: 'AVP', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'AVP after 17:00', place: 'AVP', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Aylesbury Vale Parkway, after 17:15', place: 'AVP', dir: 'out', cue: 'after', time: '17:15', note: 'what the chip for the other Aylesbury writes back' },
    { ask: 'High Wycombe after 2330', place: 'HWY', dir: 'out', cue: 'after', time: '23:30' },
    { ask: 'High Wycombe after 11.30pm', place: 'HWY', dir: 'out', cue: 'after', time: '23:30' },
    { ask: 'Amersham after 12.30am', place: 'AMR', dir: 'out', cue: 'after', time: '00:30', first: 'none', note: 'none left that night: the next day\'s first is offered' },
    { ask: 'Denham after midnight', place: 'DNM', dir: 'out', cue: 'after', time: '00:00' },
    { ask: 'after midnight to Banbury', place: 'BAN', dir: 'out', cue: 'after', time: '00:00' },
    { ask: 'Banbury after midnight', place: 'BAN', dir: 'out', cue: 'after', time: '00:00' },
    { ask: 'Noonhill', place: 'Noonhill', dir: 'out', cue: '', time: null, note: 'a word that only starts with "noon" is not noon' },
    { ask: 'aylsbury after 17:15', place: 'aylsbury', dir: 'out', cue: 'after', time: '17:15', offers: 'AYS', note: 'a slip in the middle of a word: not found, the closest offered' },
    { ask: 'aylsbury by 17:15', place: 'aylsbury', dir: 'out', cue: 'by', time: '17:15', offers: 'AYS' },
    { ask: 'gerards cross after 17:15', place: 'gerards cross', dir: 'out', cue: 'after', time: '17:15', offers: 'GER' },
    { ask: 'amersam after 17:00', place: 'amersam', dir: 'out', cue: 'after', time: '17:00', offers: 'AMR' },
    { ask: 'wycome after 17:00', place: 'wycome', dir: 'out', cue: 'after', time: '17:00', offers: 'HWY' },
    { ask: 'High Wickham after 17:00', place: 'High Wickham', dir: 'out', cue: 'after', time: '17:00', offers: 'HWY' },

    // ── Words the box does not read: the station found, and the answer says those words are not part of it ──
    { ask: 'Aylesbury at the weekend', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'at the weekend', note: 'a day the box does not read: the answer says so, and how to ask for another day' },
    { ask: 'Aylesbury after 17:15 via Amersham', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', unused: 'via Amersham', note: 'the answer says the route is not read, and each train says its own' },
    { ask: 'Aylesbury via Amersham', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'via Amersham' },
    { ask: 'Aylesbury, by 17:15, via High Wycombe', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', unused: 'via High Wycombe' },
    { ask: 'Amersham ready for 9pm', place: 'AMR', dir: 'out', cue: 'by', time: '21:00', unused: 'ready', note: '"for 9pm" is there by 9pm; "ready" is not read' },
    { ask: 'Aylesbury dep 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: '"dep" is a leaving word, as "arr" is an arriving one (owner, 15 Dec 2026); was said not to be read' },
    { ask: 'Aylesbury dept. 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'dep Aylesbury by 9am', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00', note: '"dep" before the place is leaving it, as "leaving Aylesbury by 9am" is' },

    // ── "For", "arr" and "latest": there by the time (owner, 30 Nov 2026) ──
    { ask: 'Aylesbury for 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', first: '16:11', note: '"for 17:15" is there by 17:15, as "be in … for" reads; was a guess, the 17:30 arriving 18:21' },
    { ask: 'Wycombe for 9am', place: 'HWY', dir: 'out', cue: 'by', time: '09:00', first: '08:11', note: 'was the 09:02, leaving after 9' },
    { ask: 'Aylesbury for 5.15pm', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'from Aylesbury for 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', first: '07:58' },
    { ask: 'Aylesbury for the 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', first: '17:30', note: '"for the 17:15" names a train: only "for" straight before the time is a deadline' },
    { ask: 'train for Aylesbury at 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', note: '"for" before the place is where the train goes' },
    { ask: 'for Aylesbury 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury arr 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', first: '16:11', note: 'was unread, a guess: the 17:30, arriving 18:21' },
    { ask: 'Aylesbury arr by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury 17:15 latest', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', first: '16:11', note: 'was unread, a guess: the 17:30' },
    { ask: 'Aylesbury 17:15 at the latest', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'Aylesbury latest 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15' },
    { ask: 'from Aylesbury 9am latest', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', first: '07:58' },
    { ask: 'Aylesbury after 17:15 latest', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: 'a word before the time says first' },

    // ── A dash between two places is "to" ──
    { ask: 'Aylesbury - Marylebone 17:00', place: 'AYS', dir: 'in', cue: 'guess', time: '17:00', first: '17:09', note: 'was a train going OUT, with "Marylebone" unread' },
    { ask: 'Marylebone - Aylesbury 17:00', place: 'AYS', dir: 'out', cue: 'guess', time: '17:00', first: '17:11', note: 'was no station found' },
    { ask: 'Aylesbury – Marylebone 17:00', place: 'AYS', dir: 'in', cue: 'guess', time: '17:00', note: 'an en dash' },
    { ask: 'Aylesbury-Marylebone 9am', place: 'AYS', dir: 'in', cue: 'guess', time: '09:00', note: 'joined to London: split there' },
    { ask: 'Marylebone-Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null },
    { ask: 'MYB - Banbury after 17:00', place: 'BAN', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Harrow-on-the-Hill - Marylebone 08:00', place: 'HOH', dir: 'in', cue: 'guess', time: '08:00', note: 'the dashes inside a name stay part of it' },
    { ask: 'Haddenham & Thame Parkway - Marylebone 08:00', place: 'HDM', dir: 'in', cue: 'guess', time: '08:00', note: 'an "&" in a name, then a dash' },
    { ask: 'Aylesbury - 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', note: 'a dash beside a time is not "to"' },
    { ask: 'Banbury -Marylebone 9am', place: 'BAN', dir: 'in', cue: 'guess', time: '09:00', note: 'a dash stuck to London: was "Banbury -Marylebone", no station found' },
    { ask: 'Marylebone- Banbury 9am', place: 'BAN', dir: 'out', cue: 'guess', time: '09:00' },

    // ── "Last train": the day's last, then the ones before it ──
    { ask: 'last train to Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null, last: true, first: '00:10', note: 'was no station found; the railway day runs to 03:00, so the 00:10 is the day\'s last' },
    { ask: 'the last train to Banbury', place: 'BAN', dir: 'out', cue: '', time: null, last: true, first: '00:05' },
    { ask: 'the latest train to Banbury', place: 'BAN', dir: 'out', cue: '', time: null, last: true },
    { ask: 'last trains to Oxford', place: 'OXF', dir: 'out', cue: '', time: null, last: true },
    { ask: 'last train from Aylesbury', place: 'AYS', dir: 'in', cue: '', time: null, last: true, first: '22:45' },
    { ask: 'last train to Aylesbury after 22:00', place: 'AYS', dir: 'out', cue: 'after', time: '22:00', last: true, first: '00:10' },
    { ask: 'the last train to Banbury on Saturday', place: 'BAN', dir: 'out', cue: '', time: null, last: true, day: 'saturday', first: '23:42' },
    { ask: 'last train to Aylesbury by 23:00', place: 'AYS', dir: 'out', cue: 'by', time: '23:00', first: '21:57', note: 'a deadline\'s answer is already the last that makes it' },
    { ask: 'Aylesbury last', place: 'AYS', dir: 'out', cue: '', time: null, last: true, first: '00:10', note: '"last" ending the line is the last train, with or without "train" (owner, 15 Dec 2026); was said not to be read' },

    // ── The words a question is put in, before the station ──
    { ask: 'need to be in Aylesbury by 6pm', place: 'AYS', dir: 'out', cue: 'by', time: '18:00', first: '16:41', note: 'was no station found' },
    { ask: 'want to get to Aylesbury by 6pm', place: 'AYS', dir: 'out', cue: 'by', time: '18:00' },
    { ask: 'customer needs to get to Banbury before 19:00', place: 'BAN', dir: 'out', cue: 'by', time: '19:00', first: '17:37', note: '"get to … before" is arriving by, with no choice offered, as "get to Aylesbury before 17:15" reads' },
    { ask: 'heading to Aylesbury after 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', note: 'was no station found, and Cradley Heath offered' },
    { ask: 'return from Aylesbury after 18:00', place: 'AYS', dir: 'in', cue: 'after', time: '18:00', first: '18:15', note: 'was no station found' },
    { ask: 'returning from Banbury after 18:00', place: 'BAN', dir: 'in', cue: 'after', time: '18:00' },
    { ask: 'I need to get to High Wycombe by 8am', place: 'HWY', dir: 'out', cue: 'by', time: '08:00' },
    { ask: 'customer wants to go to Bicester Village after 10:00', place: 'BIT', dir: 'out', cue: 'after', time: '10:00' },
    { ask: 'we need to be at Amersham by 9am', place: 'AMR', dir: 'out', cue: 'by', time: '09:00' },

    // ── A time said in words: read as the figures it means, and as the next to come (read at 12:00) ──
    { ask: 'Aylesbury half five', place: 'AYS', dir: 'out', cue: 'guess', time: '17:30', note: 'was unread; at 12:00 the next half five is 17:30' },
    { ask: 'Aylesbury half past five', place: 'AYS', dir: 'out', cue: 'guess', time: '17:30' },
    { ask: 'Aylesbury quarter past 5', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'amersham at quarter past five', place: 'AMR', dir: 'out', cue: 'guess', time: '17:15' },
    { ask: 'Aylesbury quarter to six', place: 'AYS', dir: 'out', cue: 'guess', time: '17:45' },
    { ask: 'Bicester North after quarter to twelve pm', place: 'BCS', dir: 'out', cue: 'after', time: '11:45', note: 'counting back from twelve crosses noon: written back as typed, or a chip read it as 23:45' },
    { ask: 'Bicester North after quarter to twelve am', place: 'BCS', dir: 'out', cue: 'after', time: '23:45' },
    { ask: "Aylesbury at five o'clock", place: 'AYS', dir: 'out', cue: 'guess', time: '17:00' },
    { ask: 'Aylesbury five thirty', place: 'AYS', dir: 'out', cue: 'guess', time: '17:30' },
    { ask: 'Aylesbury half five pm', place: 'AYS', dir: 'out', cue: 'guess', time: '17:30', note: 'with p.m. it is exact' },
    { ask: 'Banbury five pm', place: 'BAN', dir: 'out', cue: 'guess', time: '17:00' },
    { ask: 'Aylesbury half five', place: 'AYS', dir: 'out', cue: 'guess', time: '05:30', asked: '04:00', note: 'at 04:00 the next half five is 05:30' },
    { ask: 'from Aylesbury by half seven', place: 'AYS', dir: 'in', cue: 'by', time: '07:30', asked: '05:00', first: '06:21' },
    { ask: 'Aylesbury half nine', place: 'AYS', dir: 'out', cue: 'guess', time: '09:30', note: 'from 8 to 12 a 12-hour time is read as typed, and the answer says so' },
    { ask: 'Aylesbury at five', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'at five', note: 'an hour alone is no time, in words as in figures' },
    { ask: 'Jewellery Quarter after 17:00', place: 'JEQ', dir: 'out', cue: 'after', time: '17:00', note: '"quarter" in a station\'s name is not a time' },
    { ask: 'Aylesbury 10 past 5', place: 'AYS', dir: 'out', cue: 'guess', time: '17:10', note: 'was 01:05: the two figures joined across "past"' },
    { ask: 'Aylesbury twenty past five', place: 'AYS', dir: 'out', cue: 'guess', time: '17:20', note: 'was unread' },
    { ask: 'Aylesbury ten to six', place: 'AYS', dir: 'out', cue: 'guess', time: '17:50' },
    { ask: 'Aylesbury by 25 to 7', place: 'AYS', dir: 'out', cue: 'by', time: '18:35' },
    { ask: 'Aylesbury after five past nine', place: 'AYS', dir: 'out', cue: 'after', time: '09:05', note: 'from 8 to 12, read as typed' },
    { ask: 'Aylesbury 5 10', place: 'AYS', dir: 'out', cue: 'guess', time: '17:10', note: 'an hour and its minutes with a space: was 05:10, gone at 12:00' },
    { ask: 'Aylesbury 10 then 5', place: 'AYS', dir: 'out', cue: 'guess', time: null, note: 'figures parted by a word are no time, never joined' },

    // ── A 12-hour time with no a.m. or p.m. is the next one to come, from 1:00 to 7:59 (owner, 30 Nov 2026) ──
    { ask: 'Aylesbury 5.15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', first: '17:30', note: 'at 12:00 the next 5.15 is 17:15; was 05:15, gone' },
    { ask: 'Aylesbury 5.15', place: 'AYS', dir: 'out', cue: 'guess', time: '05:15', asked: '04:00', first: '06:35', note: 'at 04:00 the next 5.15 is 05:15' },
    { ask: 'Aylesbury 5:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', asked: '14:00' },
    { ask: 'Aylesbury 5.15', place: 'AYS', dir: 'out', cue: 'guess', time: '05:15', asked: '17:20', first: '06:35', note: '17:15 has gone: the next 5.15 is tomorrow morning\'s' },
    { ask: 'Aylesbury 7.30', place: 'AYS', dir: 'out', cue: 'guess', time: '07:30', asked: '23:00', first: '07:57', note: 'the next 7.30 is tomorrow morning\'s, answered from tomorrow\'s trains' },
    { ask: 'Aylesbury by 6.30', place: 'AYS', dir: 'out', cue: 'by', time: '18:30', first: '17:30' },
    { ask: 'Aylesbury 05:15', place: 'AYS', dir: 'out', cue: 'guess', time: '05:15', asked: '14:00', note: 'a leading zero is exact' },
    { ask: 'Aylesbury 5.15pm', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', asked: '04:00', note: 'p.m. is exact' },
    { ask: 'Amersham 9:00', place: 'AMR', dir: 'out', cue: 'guess', time: '09:00', asked: '14:00', note: 'from 8 to 12 it is read as typed: "9:00" and "by 8:30" are the morning' },
    { ask: 'Aylesbury 12.30', place: 'AYS', dir: 'out', cue: 'guess', time: '12:30' },
    { ask: '5.15', place: '', dir: 'out', cue: 'guess', time: '05:15', asked: '14:00', note: 'a time alone is the time lookup, exact as it always was' },
    { ask: 'Sunday 9am', place: '', dir: 'out', cue: 'guess', time: '09:00', day: 'sunday', note: 'a time alone for a day: the lookup is Sunday\'s, whatever the tab' },
    { ask: '17:15 on Saturday', place: '', dir: 'out', cue: 'guess', time: '17:15', day: 'saturday' },

    // ── A day named: answered for that date ──
    { ask: 'Aylesbury tomorrow', place: 'AYS', dir: 'out', cue: '', time: null, day: 'tomorrow', note: 'was unread, and answered from today\'s trains' },
    { ask: 'Aylesbury tomorrow after 9am', place: 'AYS', dir: 'out', cue: 'after', time: '09:00', day: 'tomorrow', first: '09:27' },
    { ask: 'Aylesbury tomorrow at 9am', place: 'AYS', dir: 'out', cue: 'guess', time: '09:00', day: 'tomorrow' },
    { ask: 'Aylesbury 17:15 tomorrow', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', day: 'tomorrow' },
    { ask: 'Aylesbury after 9am tomorrow', place: 'AYS', dir: 'out', cue: 'after', time: '09:00', day: 'tomorrow' },
    { ask: 'Aylesbury after 17:15 on Saturday', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', day: 'saturday', first: '17:27', note: 'Saturday 5 December\'s trains: the 17:27, not Monday\'s 17:30' },
    { ask: 'Aylesbury on Sunday', place: 'AYS', dir: 'out', cue: '', time: null, day: 'sunday', first: '07:53' },
    { ask: 'from Banbury on sat after 10:00', place: 'BAN', dir: 'in', cue: 'after', time: '10:00', day: 'saturday' },
    { ask: 'Aylesbury next Tuesday by 9am', place: 'AYS', dir: 'out', cue: 'by', time: '09:00', day: 'tuesday', note: 'the next Tuesday to come: the answer names the date' },
    { ask: 'Aylesbury today after 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', day: 'today' },
    { ask: 'Aylesbury 9.15 tonight', place: 'AYS', dir: 'out', cue: 'guess', time: '21:15', day: 'tonight', note: '"tonight" makes a 12-hour time the evening\'s' },
    { ask: 'Aylesbury tomorrow 5.15', place: 'AYS', dir: 'out', cue: 'guess', time: '05:15', day: 'tomorrow', note: 'another day has no "now": read as typed, and the answer says so' },

    // ── The trains page check, 2 December 2026: each read wrongly before ──
    { ask: 'Aylesbury to London.', place: 'AYS', dir: 'in', cue: '', time: null, note: 'a full stop lost London, and the train went the wrong way' },
    { ask: 'Aylesbury after 9am tomorrow.', place: 'AYS', dir: 'out', cue: 'after', time: '09:00', day: 'tomorrow' },
    { ask: 'Banbury last train.', place: 'BAN', dir: 'out', cue: '', time: null, last: true },
    { ask: 'Aylesbury arr. 9am', place: 'AYS', dir: 'out', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury Mon. 9am', place: 'AYS', dir: 'out', cue: 'guess', time: '09:00', day: 'monday' },
    { ask: 'Aylesbury Vale Pky after 9am', place: 'AVP', dir: 'out', cue: 'after', time: '09:00', note: 'was Aylesbury, whose 09:27 ends short of the Parkway' },
    { ask: 'from Aylesbury Pky after 20:00', place: 'AVP', dir: 'in', cue: 'after', time: '20:00' },
    { ask: 'from Oxford Pky by 9am', place: 'OXP', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'Aylesbury tomorrow evening 7.30', place: 'AYS', dir: 'out', cue: 'guess', time: '19:30', day: 'tomorrow' },
    { ask: 'Aylesbury Saturday night 9.30', place: 'AYS', dir: 'out', cue: 'guess', time: '21:30', day: 'saturday' },
    { ask: 'Aylesbury 5:15 in the morning', place: 'AYS', dir: 'out', cue: 'guess', time: '05:15' },
    { ask: 'Aylesbury after 3.30 this afternoon', place: 'AYS', dir: 'out', cue: 'after', time: '15:30' },
    { ask: '9.15 tonight', place: '', dir: 'out', cue: 'guess', time: '21:15', day: 'tonight', note: 'a time alone: "tonight" was not read' },
    { ask: 'half nine tonight', place: '', dir: 'out', cue: 'guess', time: '21:30', day: 'tonight' },
    { ask: 'Aylesbury by 545', place: 'AYS', dir: 'out', cue: 'by', time: '17:45', asked: '14:00', note: 'was 05:45, and answered for tomorrow morning' },
    { ask: 'Aylesbury by five fifty', place: 'AYS', dir: 'out', cue: 'by', time: '17:50', asked: '14:00' },
    { ask: 'Aylesbury after six twenty', place: 'AYS', dir: 'out', cue: 'after', time: '18:20', asked: '14:00' },
    { ask: 'Aylesbury tommorow after 17:00', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', day: 'tomorrow' },
    { ask: 'Aylesbury tonite 7.30', place: 'AYS', dir: 'out', cue: 'guess', time: '19:30', day: 'tonight' },
    { ask: 'Aylesbury London by 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00', note: 'London beside the place, with no word between: coming in' },
    { ask: 'London Aylesbury 9am', place: 'AYS', dir: 'out', cue: 'guess', time: '09:00' },
    { ask: 'SUD after 17:15', place: 'SUD', dir: 'out', cue: 'after', time: '17:15', note: 'a code is its station, never "which Sudbury?"' },

    // ── The Trains page check, round two (2 December 2026) ──
    { ask: 'Banbury by six forty five', place: 'BAN', dir: 'out', cue: 'by', time: '18:45', asked: '14:00', note: 'was 18:40, with "five" left over' },
    { ask: 'Aylesbury after six forty-five', place: 'AYS', dir: 'out', cue: 'after', time: '18:45', asked: '14:00' },
    { ask: 'Aylesbury after nine o five', place: 'AYS', dir: 'out', cue: 'after', time: '09:05', asked: '06:00' },
    { ask: 'Aylesbury after six twenty five', place: 'AYS', dir: 'out', cue: 'after', time: '18:25', asked: '14:00' },
    { ask: 'Aylesbury 17:15 or before', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', either: true, note: 'was "17:15 or later", the opposite' },
    { ask: 'Aylesbury 17:15 or after', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury earlier than 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', either: true },
    { ask: 'Aylesbury later than 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'from Aylesbury, leaving 9am or earlier', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00' },
    { ask: 'Aylesbury this evening', place: 'AYS', dir: 'out', cue: '', time: null, note: 'no time: "this evening" is said to be unread, never dropped' },
    { ask: 'Aylesbury out of Marylebone after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: '"out of" was a place beside London, and the train came back' },
    { ask: 'Aylesbury ex Marylebone after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury after half five.', place: 'AYS', dir: 'out', cue: 'after', time: '17:30', asked: '14:00' },
    { ask: 'Aylesbury quarter to six.', place: 'AYS', dir: 'out', cue: 'guess', time: '17:45', asked: '14:00' },
    { ask: 'Aylesbury 9 am London', place: 'AYS', dir: 'in', cue: 'guess', time: '09:00' },
    { ask: 'Aylesbury 9am London', place: 'AYS', dir: 'in', cue: 'guess', time: '09:00', note: 'a time between the place and London is passed over' },

    // ── The Trains page check, round three (2 December 2026) ──
    { ask: 'Aylesbury no earlier than 5pm', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', note: 'was a deadline: the opposite' },
    { ask: 'from Banbury no sooner than 9am', place: 'BAN', dir: 'in', cue: 'after', time: '09:00' },
    { ask: 'Aylesbury not before 5pm', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Denham: after 17:15', place: 'DNM', dir: 'out', cue: 'after', time: '17:15', note: 'punctuation on a name once found Haddenham & Thame Parkway' },
    { ask: 'Islip @ 17:15', place: 'ISP', dir: 'out', cue: 'guess', time: '17:15', note: 'was West Ruislip' },
    { ask: '(from Islip).', place: 'ISP', dir: 'in', cue: '', time: null },
    { ask: 'Islip -> London 9am', place: 'ISP', dir: 'in', cue: 'guess', time: '09:00' },
    { ask: 'Warwick: by 9am', place: 'WRW', dir: 'out', cue: 'by', time: '09:00', note: 'was Warwick Parkway' },
    { ask: 'Bicester: after 5pm', place: 'Bicester', which: 'BCS BIT', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'Aylesbury after 17:15).', place: 'AYS', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'Aylesbury eleven twenty three pm', place: 'AYS', dir: 'out', cue: 'guess', time: '23:23', note: 'was 11:20, with "three pm" left over' },
    { ask: 'Aylesbury six thirty one am', place: 'AYS', dir: 'out', cue: 'guess', time: '06:31' },
    { ask: 'Aylesbury seven forty-two pm', place: 'AYS', dir: 'out', cue: 'guess', time: '19:42', note: 'was 14:00' },
    { ask: 'Aylesbury six oh five pm', place: 'AYS', dir: 'out', cue: 'guess', time: '18:05' },
    { ask: 'Aylesbury after seven nineteen', place: 'AYS', dir: 'out', cue: 'after', time: '19:19', asked: '14:00' },
    { ask: 'Aylesbury quarter to twelve pm', place: 'AYS', dir: 'out', cue: 'guess', time: '11:45', note: 'was 23:45' },
    { ask: 'Aylesbury ten to 12pm', place: 'AYS', dir: 'out', cue: 'guess', time: '11:50' },
    { ask: 'Aylesbury five to twelve am', place: 'AYS', dir: 'out', cue: 'guess', time: '23:55' },
    { ask: 'London The Hawthorns 5pm', place: 'THW', dir: 'out', cue: 'guess', time: '17:00' },
    { ask: 'Harrow-on-the-Hill-London', place: 'HOH', dir: 'in', cue: '', time: null },
    { ask: 'Stratford-upon-Avon-London 9am', place: 'SAV', dir: 'in', cue: 'guess', time: '09:00' },

    // ── Found by the generated questions (test/trains-questions-generated.test.mjs, 3 Dec 2026): each read wrongly before ──
    { ask: 'Aylesbury no  later than 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', note: 'two spaces: "no later than" was not read, a guess' },
    { ask: 'Aylesbury by six forty  five', place: 'AYS', dir: 'out', cue: 'by', time: '18:45', asked: '14:00', note: 'two spaces: was 18:40, "five" left over' },
    { ask: 'Aylesbury 5.15 in the evening onwards', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: '"onwards" after the part of the day: was dropped, a guess' },
    { ask: 'Aylesbury 7.30 this evening or earlier', place: 'AYS', dir: 'out', cue: 'by', time: '19:30', either: true, note: '"or earlier" after the part of the day: both ways were not offered' },
    { ask: 'Aylesbury arriving 5pm or later', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:00', note: 'was arriving BY 17:00, the opposite' },
    { ask: 'get to Aylesbury 5pm or later', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:00', note: 'was leaving Marylebone at 17:00 or later' },
    { ask: 'from Aylesbury arriving Marylebone 9am or later', place: 'AYS', dir: 'in', cue: 'arriveAfter', time: '09:00' },
    { ask: 'Aylesbury arriving 9am or earlier', place: 'AYS', dir: 'out', cue: 'by', time: '09:00', note: 'the arriving word says which: leaving by was offered as well' },
    { ask: 'leaving Aylesbury arriving 17:15 or earlier', place: 'AYS', dir: 'in', cue: 'by', time: '17:15', note: 'was a deadline to LEAVE by: the arriving word is nearest the time' },
    { ask: 'Aylesbury leaving 17:15 latest', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15', note: 'was leaving at 17:15 or later, the opposite' },
    { ask: 'Aylesbury departing 17:15 at the latest', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15' },
    { ask: 'leaving Aylesbury 9am at the latest', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00', note: 'was arriving in London by 09:00' },
    { ask: 'Aylesbury (six forty five)', place: 'AYS', dir: 'out', cue: 'guess', time: '18:45', asked: '14:00', note: 'a closing bracket: was 18:40, "five" left over' },
    { ask: 'Aylesbury (half nine)', place: 'AYS', dir: 'out', cue: 'guess', time: '09:30', note: 'a closing bracket: was no time at all' },
    { ask: 'what time is the next train from Chorleywood', place: 'CLW', dir: 'in', cue: '', time: null, unused: 'what time is', note: '"from" after words not read: the train went OUT' },
    { ask: 'direct train leaving Islip by 9am', place: 'ISP', dir: 'in', cue: 'leaveBy', time: '09:00', unused: 'direct', note: 'was a train going out, arriving by 09:00' },
    { ask: 'direct train to The Hawthorns', place: 'THW', dir: 'out', cue: '', time: null, unused: 'direct', note: '"The" was skipped with "to", and no station was found' },
    { ask: 'to The Hawthorns from MYB from ten to six', place: 'THW', dir: 'out', cue: '', time: null, unused: 'from ten to six', note: 'words after "Hawthorns", its "The" dropped as a joiner, found no station (generated questions, seed 93; 18 Dec 2026)' },
    { ask: 'leave for The Hawthorns from ten to six in the afternoon', place: 'THW', dir: 'out', cue: '', time: null, unused: 'from ten to six', note: 'the same, said with the part of the day (generated questions, seed 73; 18 Dec 2026)' },

    // ── Read wrongly by the first fix above for "from" after unread words (review, 4 Dec 2026): words AFTER a station ──
    { ask: 'train to Aylesbury from here', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'from here', note: 'was a train coming IN' },
    { ask: 'next train to Aylesbury from here', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'from here' },
    { ask: 'can I get to Aylesbury from here', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'from here' },
    { ask: 'to Aylesbury from here after 5pm', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', unused: 'from here' },
    { ask: 'to Aylesbury leaving here 5pm or later', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', unused: 'leaving here' },
    { ask: 'train to Banbury leaving now', place: 'BAN', dir: 'out', cue: '', time: null, unused: 'leaving now' },
    { ask: 'Aylesbury coming back for the football', place: 'AYS', dir: 'in', cue: '', time: null, unused: 'coming back for the football', note: '"for" cancelled "back": was a train going out' },
    { ask: 'when is the last train from Wembley Stadium', place: 'WCX', dir: 'in', last: true, cue: '', time: null, unused: 'when is' },
    // …and a time to leave LONDON with "get to" elsewhere is when the train leaves, not when it arrives.
    { ask: 'leaving Marylebone 5pm or later to get to Aylesbury', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', note: 'was arriving after 17:00' },
    { ask: 'I need to leave London 5pm or later to get to Aylesbury', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'get to Aylesbury, leaving London 5pm or later', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'get to Aylesbury leaving Marylebone 17:00 onwards', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },

    // ── Unclear: two readings that give different trains, so the box ASKS which (owner, 4 Dec 2026) ──
    { ask: 'first train to Aylesbury by 9am', place: 'AYS', dir: 'out', cue: 'by', time: '09:00', unclear: 'firstOrBy', note: 'was the last train by 09:00, "first" dropped' },
    { ask: 'first train from Aylesbury leaving by 9am', place: 'AYS', dir: 'in', cue: 'leaveBy', time: '09:00', unclear: 'firstOrBy' },
    { ask: 'the first train to Aylesbury before 9am', place: 'AYS', dir: 'out', cue: 'by', time: '09:00', either: true, unclear: 'firstOrBy' },
    { ask: 'get to Aylesbury from 5pm', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', unclear: 'leaveOrArrive', note: 'was leaving Marylebone from 17:00' },
    { ask: 'how do I get to Aylesbury from 5pm', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', unclear: 'leaveOrArrive', unused: 'how do', note: '"get to" after words not read: was leaving from 17:00' },
    { ask: 'get to Aylesbury from London 5pm or later', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:00', unclear: 'leaveOrArrive', note: 'was arriving after 17:00' },
    { ask: 'get to Aylesbury from London after 5pm', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:00', unclear: 'leaveOrArrive' },
    { ask: 'get to London from Aylesbury from 9am', place: 'AYS', dir: 'in', cue: 'after', time: '09:00', unclear: 'leaveOrArrive' },
    // …and clear, so answered: a word says which, or "first"/"last" sits with a time that does not fight it.
    { ask: 'first train to Aylesbury after 9am', place: 'AYS', dir: 'out', cue: 'after', time: '09:00' },
    { ask: 'first train to Aylesbury arriving after 9am', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '09:00' },
    { ask: 'last train to Aylesbury arriving after 22:00', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '22:00', last: true, first: '00:10', note: 'was the FIRST trains arriving after 22:00' },
    { ask: 'arriving Aylesbury from 5pm', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:00', note: 'was leaving Marylebone from 17:00' },
    { ask: 'from Aylesbury arriving Marylebone from 9am', place: 'AYS', dir: 'in', cue: 'arriveAfter', time: '09:00' },
    { ask: 'get to Aylesbury from London by 5pm', place: 'AYS', dir: 'out', cue: 'by', time: '17:00' },
    { ask: 'Aylesbury from London after 5pm', place: 'AYS', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'get to Aylesbury from 5pm leaving', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', note: 'a leaving word after the time says which' },
    { ask: 'get to Aylesbury from London 5pm or later arriving', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:00' },
    { ask: 'need to be in Aylesbury from 5pm', place: 'AYS', dir: 'out', cue: 'by', time: '17:00', note: 'to BE there from 17:00 is to arrive by it' },
    { ask: 'be in London from Aylesbury from 9am', place: 'AYS', dir: 'in', cue: 'by', time: '09:00' },
    { ask: 'get to Aylesbury from London 5pm', place: 'AYS', dir: 'out', cue: 'by', time: '17:00', unclear: 'leaveOrBy', note: 'leaving London at 17:00, or there by it' },

    // ── Read wrongly on 4 December 2026: a trip back that names where it goes, leaving FOR a place, a span ──
    { ask: 'get back to Aylesbury after 17:15', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', note: 'was a train FROM Aylesbury' },
    { ask: 'leave for Aylesbury by 17:15', place: 'AYS', dir: 'out', cue: 'leaveBy', time: '17:15', note: 'was a train coming back' },
    { ask: 'departing for Banbury by 18:00', place: 'BAN', dir: 'out', cue: 'leaveBy', time: '18:00' },
    { ask: 'Aylesbury from 9 to noon', place: 'AYS', dir: 'out', cue: 'after', time: null, note: 'a span, not "nine minutes to noon"' },

    // ── The Find a train audit, 15 December 2026: each read wrongly before, or a reading the owner decided ──
    // "Get to" after words the box does not read: the time is when the train GETS THERE, as without them (was leaving after).
    { ask: 'how do I get to Aylesbury after 5pm', place: 'AYS', dir: 'out', cue: 'arriveAfter', time: '17:00', unused: 'how do', first: '16:11', note: 'was LEAVING after 17:00, the 17:30' },
    { ask: 'how do I get to Aylesbury 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', unused: 'how do', note: 'was a guess, leaving after' },
    { ask: 'how do I get to Aylesbury until 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', unused: 'how do', note: 'was both ways offered: "get to" says arriving' },
    { ask: 'best way to get to Banbury later than 18:00', place: 'BAN', dir: 'out', cue: 'arriveAfter', time: '18:00', unused: 'best way' },
    { ask: 'train to Aylesbury from here after 5pm', place: 'AYS', dir: 'out', cue: 'after', time: '17:00', unused: 'from here', note: 'no arrival said: still leaving after' },
    // "First", "last", "earliest", "latest" opening or ending the line, with no "train" (owner's call 10).
    { ask: 'first to Oxford', place: 'OXF', dir: 'out', cue: '', time: null, note: 'was the next train from now, "first" dropped as a joiner' },
    { ask: 'Oxford first', place: 'OXF', dir: 'out', cue: '', time: null },
    { ask: 'earliest to Oxford please', place: 'OXF', dir: 'out', cue: '', time: null },
    { ask: 'latest to Oxford', place: 'OXF', dir: 'out', cue: '', time: null, last: true, note: 'was the next train from now' },
    { ask: 'Oxford latest', place: 'OXF', dir: 'out', cue: '', time: null, last: true },
    { ask: 'Oxford last tomorrow', place: 'OXF', dir: 'out', cue: '', time: null, last: true, day: 'tomorrow' },
    { ask: 'last back from Bicester', place: 'Bicester', which: 'BCS BIT', dir: 'in', cue: '', time: null, last: true, note: 'was "last" said not to be read' },
    { ask: 'last to Aylesbury by 23:00', place: 'AYS', dir: 'out', cue: 'by', time: '23:00', first: '21:57', note: 'a deadline\'s answer is already the last that makes it' },
    { ask: 'first to Aylesbury by 9am', place: 'AYS', dir: 'out', cue: 'by', time: '09:00', unclear: 'firstOrBy' },
    { ask: 'what is the first to Oxford', place: 'OXF', dir: 'out', cue: '', time: null, unused: 'what is first', note: 'in the middle: not read, and said — was dropped with "what is" said' },
    { ask: 'what is the latest to Oxford', place: 'OXF', dir: 'out', cue: '', time: null, unused: 'what is latest' },
    { ask: 'Oxford 17:15 latest', place: 'OXF', dir: 'out', cue: 'by', time: '17:15', note: '"latest" after a time is its deadline, never the last train' },
    { ask: 'Oxford 5.15 in the evening latest', place: 'OXF', dir: 'out', cue: 'by', time: '17:15' },
    // A later word of several stations' names is asked; a word that only describes one is no station (owner's call 3).
    { ask: 'Parkway after 17:00', place: 'Parkway', which: 'AVP HDM OXP STY WRP', dir: 'out', cue: 'after', time: '17:00', note: 'was Haddenham & Thame Parkway, unasked' },
    { ask: 'Hill', place: 'Hill', which: 'BSW HOH SDH', dir: 'out', cue: '', time: null },
    { ask: 'London Bridge after 5pm', place: 'Bridge', offers: 'SGB', dir: 'out', cue: 'after', time: '17:00', note: 'was Smethwick Galton Bridge, unasked' },
    { ask: 'Marylebone Road', place: 'Road', offers: 'SUD', dir: 'out', cue: '', time: null, note: 'was Sudbury & Harrow Road' },
    { ask: 'Wycombe', place: 'HWY', dir: 'out', cue: '', time: null, note: 'a place is how people name their station: kept' },
    { ask: 'Thame after 8am', place: 'HDM', dir: 'out', cue: 'after', time: '08:00' },
    { ask: 'Harrow after 10:00', place: 'HOH', dir: 'out', cue: 'after', time: '10:00', note: 'opens Harrow-on-the-Hill\'s name: that station, the others offered' },
    { ask: 'how do I get to Harrow on the Hill from ten to six', place: 'HOH', dir: 'out', cue: '', time: null, unused: 'how do from ten to six', note: 'words both sides of the name: was no station at all' },
    // "Past" is never a span; "from ten to six" may be (owner's call 4).
    { ask: 'from Bicester North, from twenty past five', place: 'BCS', dir: 'in', cue: 'after', time: '17:20', note: 'was said not to be read' },
    { ask: 'Banbury from five past nine', place: 'BAN', dir: 'out', cue: 'after', time: '09:05' },
    { ask: 'Aylesbury from ten to six', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'from ten to six', note: 'from 10 to 6, or 17:50: not read, and said' },
    // A bare hour from 13 to 23, or with the part of the day said (owner's call 2).
    { ask: 'Oxford 21', place: 'OXF', dir: 'out', cue: 'guess', time: '21:00', note: 'was "add the minutes: 21:00"' },
    { ask: 'Oxford by 18', place: 'OXF', dir: 'out', cue: 'by', time: '18:00' },
    { ask: 'Oxford 9 tonight', place: 'OXF', dir: 'out', cue: 'guess', time: '21:00', day: 'tonight', note: 'was "9 is not a time this box reads"' },
    { ask: 'Oxford 7 in the evening', place: 'OXF', dir: 'out', cue: 'guess', time: '19:00' },
    { ask: 'Oxford 8 in the morning', place: 'OXF', dir: 'out', cue: 'guess', time: '08:00' },
    { ask: 'Banbury in 20 minutes', place: 'BAN', dir: 'out', cue: 'guess', time: null, note: 'a wait, never 20:00' },
    // "Tonight" with a time it is not (owner's call 11): not read, and asked.
    { ask: 'Oxford tonight 08:00', place: 'OXF', dir: 'out', cue: 'guess', time: null, day: 'tonight', note: 'was 08:00 today, unasked' },
    { ask: 'Oxford 9am tonight', place: 'OXF', dir: 'out', cue: 'guess', time: null, day: 'tonight' },
    { ask: 'Oxford 08:00 in the evening', place: 'OXF', dir: 'out', cue: 'guess', time: null },
    { ask: 'Oxford tonight 20:00', place: 'OXF', dir: 'out', cue: 'guess', time: '20:00', day: 'tonight' },
    { ask: 'Oxford tonight 00:30', place: 'OXF', dir: 'out', cue: 'guess', time: '00:30', day: 'tonight', first: 'none' },
    // Dates inside the books (owner's call 9): read as the next time they come round, from Monday 30 November.
    { ask: 'Aylesbury 26 Dec after 10:00', place: 'AYS', dir: 'out', cue: 'after', time: '10:00', day: '12-26', first: '10:27', note: 'was said not to be read, and answered for today' },
    { ask: 'Aylesbury 26 December after 10:00', place: 'AYS', dir: 'out', cue: 'after', time: '10:00', day: '12-26' },
    { ask: 'Aylesbury 26/12 after 10:00', place: 'AYS', dir: 'out', cue: 'after', time: '10:00', day: '12-26' },
    { ask: 'Aylesbury Boxing Day after 10:00', place: 'AYS', dir: 'out', cue: 'after', time: '10:00', day: '12-26' },
    { ask: 'Aylesbury Christmas Eve after 22:00', place: 'AYS', dir: 'out', cue: 'after', time: '22:00', day: '12-24' },
    { ask: 'Oxford Christmas Day', place: 'OXF', dir: 'out', cue: '', time: null, day: '12-25', first: 'none', note: 'no train runs on Christmas Day' },
    { ask: "Oxford New Year's Eve after 20:00", place: 'OXF', dir: 'out', cue: 'after', time: '20:00', day: '12-31' },
    { ask: "Oxford New Year's Day", place: 'OXF', dir: 'out', cue: '', time: null, day: '01-01' },
    { ask: 'from Banbury on 2 January by 9am', place: 'BAN', dir: 'in', cue: 'by', time: '09:00', day: '01-02' },
    { ask: 'Oxford the 26th', place: 'OXF', dir: 'out', cue: '', time: null, note: 'an ordinal alone: which month? Not read, and said (`Question.unread`)' },
    // The ways "tomorrow" is mistyped, each read (Trains audit, 15 Dec 2026: only three were pinned).
    { ask: 'Aylesbury tomorow', place: 'AYS', dir: 'out', cue: '', time: null, day: 'tomorrow' },
    { ask: 'Aylesbury tommorrow', place: 'AYS', dir: 'out', cue: '', time: null, day: 'tomorrow' },
    { ask: 'Aylesbury tomoz', place: 'AYS', dir: 'out', cue: '', time: null, day: 'tomorrow' },
    { ask: 'Aylesbury tmr', place: 'AYS', dir: 'out', cue: '', time: null, day: 'tomorrow' },
    // A word that names Object.prototype's keys is a word like any other, never a day or a time (Trains audit, 15 Dec 2026).
    { ask: 'Oxford constructor', place: 'OXF', dir: 'out', cue: '', time: null, unused: 'constructor', note: 'was a day that was the Object function' },
    { ask: 'Oxford __proto__', place: 'OXF', dir: 'out', cue: '', time: null, unused: '__proto__' },
    { ask: 'Oxford toString evening', place: 'OXF', dir: 'out', cue: '', time: null, unused: 'toString' },

]);
