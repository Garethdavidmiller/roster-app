'use strict';

/**
 * functions/roster-other-days.js — what a roster cell reads as when it names an OTHER-FAMILY day: Training, Induction,
 * Assessment, Team Day, Union course or Meeting (OTHER_DAYS.md). Requires cell-day-rules.js alone. `normaliseShift` asks it before any
 * time is read.
 * Read first: `.claude/rules/roster-import.md` — the import's whole contract.
 *
 * ── THE GRAMMAR IT WRITES ──
 * `FLAVOUR [" RDW"] [" HH:MM-HH:MM"]` — the client's own (`_OTHER_RE`, other-day.js), which the calendar, the pay
 * engine and firestore.rules all read. A deliberate duplicate of the RECOGNITION side only: CommonJS cannot import a
 * browser ES module. An RDW marker on either side ("TRG RDW", "RDW TRG") marks a rest day and is kept as " RDW".
 *
 * ── EACH SENTINEL IS ALSO ITS OWN ALIAS ──
 * The prompt asks the model to return the sentinel ("MEET" for MTG), so one this grammar did not know would turn every
 * meeting an obedient model returned into an UNREADABLE cell. roster-prompt-parity.test.mjs checks both sides.
 *
 * ── A MEETING IS ALWAYS A MEETING, TIMES AND ALL (owner decision) ──
 * "MTG should always be other (with the meeting flavour)." A time printed with it is the meeting's own and worth
 * keeping, in either order. Read whole, or else sent to review — never saved as a plain SHIFT with the meeting silently
 * gone.
 *
 * The other five carry no times on the roster, so a timed one goes to review in EITHER order ("TRG 08:00-16:00",
 * "08:00-16:00 TRG"), never as a plain shift. `namesOtherDay` is how `normaliseShift` refuses to keep the time and drop
 * the code.
 *
 * ── TRG AT THE END, ASSESSMENT AT THE START (owner, 24 Dec 2026) ──
 * With no time in it, a cell ending in TRG is a training day whatever comes before ("DISP TRG", "PIDD TRG"), and one
 * starting with Assessment is an assessment day whatever follows ("Assessment See AB"). `wordyOtherDay`.
 */

const { NAMES_A_STATUS } = require('./cell-day-rules');

/** The roster's words → the app's sentinel. Explicit, never first-letter dispatch, which would map a new alias onto the
 * wrong flavour. */
const OTHER_DAY_ALIASES = {
    TRG: 'TRG', TRAINING: 'TRG', TRAIN: 'TRG',
    IND: 'IND', INDUCTION: 'IND',
    ASSESS: 'ASSESS', ASSESSMENT: 'ASSESS', ASSESSMENTS: 'ASSESS',
    TEAM: 'TEAM', 'TEAM DAY': 'TEAM', 'TEAM DAYS': 'TEAM',
    UNION: 'UNION', 'UNION COURSE': 'UNION',
    MTG: 'MEET', MEET: 'MEET', MEETING: 'MEET', MEETINGS: 'MEET',
};

/** A bare Other-family cell: the flavour word, with an RDW marker on either side or neither. */
const BARE_OTHER_DAY = /^(?:RDW\s+)?(TRG|TRAINING|TRAIN|IND(?:UCTION)?|ASSESS(?:MENTS?)?|TEAM(?:\s+DAYS?)?|UNION(?:\s+COURSE)?|MTG|MEET(?:INGS?)?)(?:\s+(RDW))?$/;

/** The roster's words for a MEETING, as whole words, so `MEETS` is not one. Upper case only. */
const MEETING_WORD = /\b(?:MTG|MEET(?:INGS?)?)\b/;

/**
 * Read a MEETING cell that carries its times, in any order, as `MEET[" RDW"] HH:MM-HH:MM`. The cell must hold the
 * meeting word, one time range and at most an RDW marker, and nothing else.
 * @param {string} s  the cell, trimmed and upper-cased
 * @param {(h1: string, m1: string, h2: string, m2: string) => boolean} workedRange  normaliseShift's own time check
 * @returns {string|null}
 */
function meetingWithTimes(s, workedRange) {
    if (!MEETING_WORD.test(s)) return null;
    let rest = s.replace(MEETING_WORD, ' ');
    const time = rest.match(/(\d{1,2})[:.]?(\d{2})[\s\-–]+(\d{1,2})[:.]?(\d{2})/);
    if (!time || !workedRange(time[1], time[2], time[3], time[4])) return null;
    rest = rest.replace(time[0], ' ');
    const rdw = /\bRDW\b/.test(rest);
    if (rdw) rest = rest.replace(/\bRDW\b/, ' ');
    if (rest.trim() !== '') return null;
    const range = `${time[1].padStart(2, '0')}:${time[2]}-${time[3].padStart(2, '0')}:${time[4]}`;
    return `MEET${rdw ? ' RDW' : ''} ${range}`;
}

/** A clock time, in any form a roster prints: "14:00", "14.00", "1400", "600". Never a duty code's number ("D123"). */
const ANY_TIME = /\b(?:\d{1,2}[:.]\d{2}|\d{3,4})\b/;

/**
 * A training or assessment day with other words in the cell (the header's last rule). Refused, so the admin decides,
 * where the cell holds a time or its other words name another kind of day ("AL TRG", "MTG TRG"). "SEE AB" is a person
 * to report to, so their initials are never read as a code.
 * @param {string} s  the cell, trimmed and upper-cased @returns {string|null}
 */
function wordyOtherDay(s) {
    if (ANY_TIME.test(s)) return null;
    const rdw = /^RDW\s|\sRDW$/.test(s);
    const cell = s.replace(/^RDW\s+|\s+RDW$/g, '');
    const [flavour, others] = /\sTRG$/.test(cell) ? ['TRG', cell.slice(0, -4)]
        : /^ASSESSMENTS?\s/.test(cell) ? ['ASSESS', cell.replace(/^ASSESSMENTS?\s+/, '').replace(/\bSEE\s+\S+/, ' ')]
        : [null, ''];
    if (!flavour || NAMES_A_STATUS.test(others) || namesOtherDay(others) || /\bRDW\b/.test(others)) return null;
    return rdw ? `${flavour} RDW` : flavour;
}

/**
 * The Other-family value this cell reads as, or null when it is not a clean Other-family cell.
 * @param {string} s  the cell, trimmed and upper-cased
 * @param {(h1: string, m1: string, h2: string, m2: string) => boolean} workedRange
 * @returns {string|null}
 */
function readOtherDayCell(s, workedRange) {
    const bare = s.match(BARE_OTHER_DAY);
    if (bare) {
        const flavour = OTHER_DAY_ALIASES[/** @type {keyof typeof OTHER_DAY_ALIASES} */ (bare[1].replace(/\s+/g, ' '))];
        const rdw = /^RDW\s/.test(s) || !!bare[2];
        return rdw ? `${flavour} RDW` : flavour;
    }
    return meetingWithTimes(s, workedRange) ?? wordyOtherDay(s);
}

/** The first word of every Other-family label, as whole words — from the alias table, so there is no second list. */
const OTHER_DAY_WORD = new RegExp(`\\b(?:${[...new Set(Object.keys(OTHER_DAY_ALIASES).map(k => k.split(' ')[0]))].join('|')})\\b`);

/**
 * Does the cell NAME any Other-family day anywhere? `normaliseShift`'s trailing-content path asks, so that "06:00-14:00
 * TRG" goes to review rather than losing its code to leave a plain shift. A meeting read whole never reaches it.
 * @param {string} s  upper-cased
 * @returns {boolean}
 */
function namesOtherDay(s) { return OTHER_DAY_WORD.test(s); }

module.exports = { OTHER_DAY_ALIASES, readOtherDayCell, namesOtherDay };
