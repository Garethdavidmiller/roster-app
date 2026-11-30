// @ts-check
/**
 * trains-questions.mjs — the questions people type into Trains → Find a train, and what each one means.
 * DATA ONLY: test/trains-questions.test.mjs reads every line through the page's own reader (`parseQuestion` in
 * trains-journey.js) and fails, with a table, on any line it reads differently.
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
 *            'guess'   no word said which, so it is read as 'after' and the answer says it guessed;
 *            ''        no time was typed.
 *   time   the time, as 'HH:MM' on the 24-hour clock, or null where none was typed or the box cannot read it.
 *
 * And, only where they apply:
 *   either: true    a bare "before", "until" or "till": answered as arriving by, with "leave by" offered as well.
 *   offers: 'AYS'   no station is found, and this is the first one "Did you mean" offers.
 *   unused: '…'     the words after the station the box does not read (the answer says so).
 *   first: '16:11'  the first train the answer gives on Monday 30 November 2026, or 'none' when no train that day
 *                   fits. Only on a few lines: a timetable change would otherwise break many lines at once.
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
 * @property {'after'|'by'|'leaveBy'|'guess'|''} cue
 * @property {string|null} time
 * @property {true} [either]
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
    { ask: 'Aylesbury for 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', known: 'wrong', note: '"for 17:15" usually means there by 17:15, as "be in … for" already reads; today a guess (leaving after), which the answer says' },
    { ask: 'Wycombe for 9am', place: 'HWY', dir: 'out', cue: 'guess', time: '09:00', known: 'wrong', note: 'a passenger "for 9am" means there by 9 (the 08:11); today the 09:02 leaving after' },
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
    { ask: 'Aylesbury 5.15', place: 'AYS', dir: 'out', cue: 'guess', time: '05:15', known: 'wrong', note: '"5.15" is 05:15, as the time box always read it, and the answer shows 05:15 — but asked in the afternoon it almost certainly means 17:15: for the owner to decide' },
    { ask: 'Banbury 17.37', place: 'BAN', dir: 'out', cue: 'guess', time: '17:37' },
    { ask: 'Banbury 5:37 pm', place: 'BAN', dir: 'out', cue: 'guess', time: '17:37' },
    { ask: 'hw 17:30', place: 'HWY', dir: 'out', cue: 'guess', time: '17:30' },
    { ask: 'Aylesbury 17:15 or later', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', unused: 'or later', note: '"or later" is not read; the guess is the reading meant' },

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
    { ask: 'from Aylesbury', place: 'AYS', dir: 'in', cue: '', time: null, first: '05:02' },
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
    { ask: 'leaving Aylesbury at 17:15', place: 'AYS', dir: 'in', cue: 'guess', time: '17:15', note: 'leaving a place, at a time: coming back, a guess' },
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
    { ask: 'Princes Risborough 7.05am arriving London', place: 'PRR', dir: 'in', cue: 'by', time: '07:05', first: '06:13', note: 'the time is when it gets to London: the 06:13, arriving 07:02' },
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
    { ask: 'London Marylebone from Banbury', place: 'BAN', dir: 'in', cue: '', time: null, first: '05:17', note: 'Marylebone named first, coming back' },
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
    { ask: 'Aylesbury', place: 'AYS', dir: 'out', cue: '', time: null, first: '06:35' },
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
    { ask: 'Gerrards Cross for 9', place: 'GER', dir: 'out', cue: 'guess', time: null },
    { ask: 'High Wycombe arriving 9', place: 'HWY', dir: 'out', cue: 'by', time: null },
    { ask: 'Warwick Parkway by 10', place: 'WRP', dir: 'out', cue: 'by', time: null },
    { ask: 'Gerrards Cross to London before 8', place: 'GER', dir: 'in', cue: 'by', time: null, either: true },
    { ask: 'High Wycombe to Marylebone arriving by 9', place: 'HWY', dir: 'in', cue: 'by', time: null },
    { ask: 'Amersham by 9 tomorrow', place: 'AMR', dir: 'out', cue: 'by', time: null, unused: 'tomorrow' },
    { ask: 'Aylesbury arriving by 17:15 leaving after 16:00', place: 'AYS', dir: 'out', cue: 'by', time: null, note: 'two times: neither is read' },
    { ask: 'Aylesbury after 6pm and before 8pm', place: 'AYS', dir: 'out', cue: 'after', time: null },

    // ── Station names as people type them: short forms, codes, initials, slips ──
    { ask: 'gerrards x after 17:15', place: 'GER', dir: 'out', cue: 'after', time: '17:15' },
    { ask: 'moor st after 15:30', place: 'BMO', dir: 'out', cue: 'after', time: '15:30' },
    { ask: 'wycombe after 5pm', place: 'HWY', dir: 'out', cue: 'after', time: '17:00' },
    { ask: 'bham moor st after 9am', place: 'BMO', dir: 'out', cue: 'after', time: '09:00' },
    { ask: 'brum after 10:00', place: 'BMO', dir: 'out', cue: 'after', time: '10:00' },
    { ask: 'w ruislip after 18:00', place: 'WRU', dir: 'out', cue: 'after', time: '18:00' },
    { ask: 'Ruislip after 18:00', place: 'WRU', dir: 'out', cue: 'after', time: '18:00' },
    { ask: 'risborough after 4.30pm', place: 'PRR', dir: 'out', cue: 'after', time: '16:30' },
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
    { ask: 'bicester after 7pm', place: 'BIT', dir: 'out', cue: 'after', time: '19:00' },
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
    { ask: 'Aylesbury tomorrow', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'tomorrow', note: 'the answer says "tomorrow" is not read, and how to ask for another day' },
    { ask: 'Aylesbury tomorrow after 9am', place: 'AYS', dir: 'out', cue: 'after', time: '09:00', unused: 'tomorrow' , known: 'gap', note: 'the day is not read: answered with today’s trains, which on another timetable day are different ones'},
    { ask: 'Aylesbury tomorrow at 9am', place: 'AYS', dir: 'out', cue: 'guess', time: '09:00', unused: 'tomorrow' , known: 'gap', note: 'the day is not read: answered with today’s trains, which on another timetable day are different ones'},
    { ask: 'Aylesbury 17:15 tomorrow', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', unused: 'tomorrow' , known: 'gap', note: 'the day is not read: answered with today’s trains, which on another timetable day are different ones'},
    { ask: 'Aylesbury after 17:15 on Saturday', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', unused: 'on Saturday' , known: 'gap', note: 'the day is not read: answered with today’s trains, which on another timetable day are different ones'},
    { ask: 'Aylesbury after 17:15 via Amersham', place: 'AYS', dir: 'out', cue: 'after', time: '17:15', unused: 'via Amersham', note: 'the answer says the route is not read, and each train says its own' },
    { ask: 'Aylesbury via Amersham', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'via Amersham' },
    { ask: 'Aylesbury, by 17:15, via High Wycombe', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', unused: 'via High Wycombe' },
    { ask: 'Amersham ready for 9pm', place: 'AMR', dir: 'out', cue: 'guess', time: '21:00', unused: 'ready' },
    { ask: 'Aylesbury dep 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', unused: 'dep', note: '"dep" is not read; the guess happens to be the reading meant' },

    // ── Known faults: today's reading, recorded as it is, for the owner to decide ──
    { ask: 'Aylesbury arr 17:15', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', unused: 'arr', known: 'wrong', note: '"arr" is not read, so it is a guess, leaving after 17:15: the 17:30, arriving 18:21. The answer says it guessed' },
    { ask: 'Aylesbury arr by 17:15', place: 'AYS', dir: 'out', cue: 'by', time: '17:15', unused: 'arr', note: '"by" saves it: arriving by' },
    { ask: 'Aylesbury 17:15 latest', place: 'AYS', dir: 'out', cue: 'guess', time: '17:15', unused: 'latest', known: 'wrong', note: '"latest" is not read, so a guess, leaving after 17:15: the 17:30. The answer says it guessed' },
    { ask: 'Aylesbury - Marylebone 17:00', place: 'AYS', dir: 'out', cue: 'guess', time: '17:00', unused: 'Marylebone', known: 'wrong', note: 'a dash is not "to": the train is read as going OUT, and "Marylebone" left unread. The answer says it guessed' },
    { ask: 'Marylebone - Aylesbury 17:00', place: 'Marylebone - Aylesbury', dir: 'out', cue: 'guess', time: '17:00', known: 'gap', note: 'no station found, and none offered' },
    { ask: 'last train to Aylesbury', place: 'last train to Aylesbury', dir: 'out', cue: '', time: null, known: 'gap', note: '"last" is not read: no station found, and none offered' },
    { ask: 'the last train to Banbury', place: 'last train to Banbury', dir: 'out', cue: '', time: null, known: 'gap' },
    { ask: 'need to be in Aylesbury by 6pm', place: 'need to be in Aylesbury', dir: 'out', cue: 'by', time: '18:00', known: 'gap', note: 'a sentence before the station: no station found' },
    { ask: 'want to get to Aylesbury by 6pm', place: 'want to get to Aylesbury', dir: 'out', cue: 'by', time: '18:00', known: 'gap' },
    { ask: 'customer needs to get to Banbury before 19:00', place: 'customer needs to get to Banbury', dir: 'out', cue: 'by', time: '19:00', either: true, known: 'gap' },
    { ask: 'heading to Aylesbury after 17:00', place: 'heading to Aylesbury', dir: 'out', cue: 'after', time: '17:00', offers: 'CRA', known: 'gap', note: '"heading" is not read: no station found, and the closest offered is not Aylesbury' },
    { ask: 'return from Aylesbury after 18:00', place: 'return from Aylesbury', dir: 'out', cue: 'after', time: '18:00', known: 'gap', note: '"return" is not read: no station found' },
    { ask: 'Aylesbury half five', place: 'AYS', dir: 'out', cue: '', time: null, unused: 'half five', known: 'gap', note: 'spoken times are not read: answered with no time, and the answer says "half five" is not part of it' },
    { ask: 'Aylesbury quarter past 5', place: 'AYS', dir: 'out', cue: 'guess', time: null, unused: 'quarter past', known: 'gap' },
    { ask: 'amersham at quarter past five', place: 'AMR', dir: 'out', cue: '', time: null, unused: 'at quarter past five', known: 'gap' },

]);
