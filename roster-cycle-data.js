// @ts-check
// roster-cycle-data.js — the week-by-week shift patterns for each roster type. Pure data, read through
// getRosterForMember (roster-data.js).
//
// A PATTERN HAS NO START DATE. getBaseShift reads these tables for every date, past and future, so editing a week in
// place — or a cycle's length or reference Sunday in CONFIG — redraws every day already worked and re-judges the leave
// recorded on them, with nothing to say so. A NEW base roster (the CEA link from January 2027, `cea2027Roster`) is a NEW
// table: its own export here, its own length and reference Sunday in CONFIG, its own roster type in roster-data.js, and each
// member moved onto it by a dated `rosterChanges` entry (docs/NEW_LINK_START.md → "When the new link starts").
// Edit a week in place only to correct a cell that was always wrong; roster-data.test.mjs pins every week.

// CEA — main, 20 weeks. SPARE: can be rostered ANY day, ANY shift during that week.
export const weeklyRoster = {
    1:  { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    2:  { sun: '14:30-23:25', mon: '15:15-23:55', tue: '15:15-23:55', wed: '15:15-23:55', thu: '15:15-23:55', fri: 'RD',          sat: 'RD'          },
    3:  { sun: 'RD',          mon: 'RD',          tue: '06:20-14:20', wed: '06:20-14:20', thu: '06:20-14:20', fri: '06:20-14:20', sat: '06:20-14:00' },
    4:  { sun: '07:15-15:45', mon: 'RD',          tue: '06:20-14:20', wed: '06:20-14:20', thu: 'RD',          fri: 'RD',          sat: '14:45-23:55' },
    5:  { sun: '14:30-23:25', mon: '14:00-22:30', tue: '14:00-22:30', wed: '14:00-22:30', thu: '14:00-22:30', fri: '15:15-23:55', sat: 'RD'          },
    6:  { sun: 'RD',          mon: '06:20-14:20', tue: '08:00-16:30', wed: '08:00-16:30', thu: '08:00-16:30', fri: '08:00-16:30', sat: 'RD'          },
    7:  { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    8:  { sun: '07:15-15:45', mon: '06:20-13:45', tue: 'RD',          wed: 'RD',          thu: '13:30-22:00', fri: '14:00-22:30', sat: '13:30-21:00' },
    9:  { sun: 'RD',          mon: '11:00-19:30', tue: '11:00-19:30', wed: '11:00-19:30', thu: '11:00-19:30', fri: '11:00-19:30', sat: 'RD'          },
    10: { sun: 'RD',          mon: 'RD',          tue: '15:15-23:55', wed: '15:15-23:55', thu: '15:15-23:55', fri: '15:15-23:55', sat: '14:45-23:55' },
    11: { sun: 'RD',          mon: '08:00-16:30', tue: '13:30-22:00', wed: 'RD',          thu: 'RD',          fri: '06:20-13:35', sat: '06:20-14:50' },
    12: { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    13: { sun: 'RD',          mon: 'RD',          tue: '14:00-22:30', wed: '14:00-22:30', thu: '14:00-22:30', fri: '14:00-22:30', sat: '14:30-22:00' },
    14: { sun: '14:30-23:25', mon: '14:00-22:30', tue: 'RD',          wed: 'RD',          thu: 'RD',          fri: '08:00-16:30', sat: '06:20-14:50' },
    15: { sun: '07:15-15:45', mon: '06:20-13:35', tue: '06:20-13:35', wed: '06:20-13:35', thu: '06:20-13:35', fri: 'RD',          sat: 'RD'          },
    16: { sun: 'RD',          mon: '08:00-16:30', tue: '08:00-16:30', wed: '08:00-16:30', thu: 'RD',          fri: 'RD',          sat: 'RD'          },
    17: { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    18: { sun: '13:00-21:00', mon: '15:15-23:55', tue: 'RD',          wed: 'RD',          thu: '06:20-14:20', fri: '06:20-14:20', sat: '06:20-14:50' },
    19: { sun: 'RD',          mon: 'RD',          tue: '06:20-13:45', wed: '06:20-13:45', thu: '06:20-13:45', fri: '06:20-13:45', sat: '12:00-20:00' },
    20: { sun: '08:30-16:30', mon: '06:20-14:20', tue: 'RD',          wed: 'RD',          thu: '08:00-16:30', fri: '13:30-22:00', sat: '14:30-22:00' },
};

// CEA — the link from January 2027, 26 weeks: Balanced V6, the design colleagues chose (DECISIONS.md → "The new CEA link").
// Copied cell for cell from newlink-proposals.js; newlink-config.test.mjs holds the two together. NOBODY IS ON IT UNTIL A
// `rosterChanges` ENTRY MOVES THEM (docs/NEW_LINK_START.md): until then it is waiting here and draws nothing.
// Weeks 1, 6, 11, 16 and 21 are the cover weeks.
export const cea2027Roster = {
    1:  { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    2:  { sun: 'RD',          mon: '15:45-23:55', tue: 'RD',          wed: '15:45-23:55', thu: '15:45-23:55', fri: 'RD',          sat: 'RD'          },
    3:  { sun: 'RD',          mon: 'RD',          tue: '06:20-14:20', wed: 'RD',          thu: '07:30-16:00', fri: '07:30-16:00', sat: '08:00-16:30' },
    4:  { sun: '07:15-15:45', mon: '07:30-16:00', tue: 'RD',          wed: '06:20-14:20', thu: '06:20-14:20', fri: 'RD',          sat: 'RD'          },
    5:  { sun: 'RD',          mon: 'RD',          tue: '15:45-23:55', wed: '15:45-23:55', thu: 'RD',          fri: '14:00-22:30', sat: '14:30-22:30' },
    6:  { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    7:  { sun: '15:15-23:25', mon: '15:45-23:55', tue: '15:45-23:55', wed: '15:45-23:55', thu: '15:45-23:55', fri: 'RD',          sat: 'RD'          },
    8:  { sun: 'RD',          mon: '12:00-20:30', tue: '12:00-20:30', wed: '12:00-20:30', thu: 'RD',          fri: 'RD',          sat: '06:20-15:00' },
    9:  { sun: '07:15-15:45', mon: '06:20-13:35', tue: 'RD',          wed: '06:20-13:45', thu: '06:20-14:20', fri: '06:20-13:35', sat: '06:20-14:50' },
    10: { sun: 'RD',          mon: 'RD',          tue: '13:30-22:00', wed: '14:00-22:30', thu: '14:00-22:30', fri: '15:45-23:55', sat: '15:00-23:55' },
    11: { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    12: { sun: 'RD',          mon: '06:20-14:20', tue: '07:30-16:00', wed: '07:30-16:00', thu: '07:30-16:00', fri: '06:20-14:20', sat: 'RD'          },
    13: { sun: 'RD',          mon: '07:30-16:00', tue: '07:30-16:00', wed: '07:30-16:00', thu: 'RD',          fri: 'RD',          sat: '06:20-14:50' },
    14: { sun: '07:15-15:45', mon: '06:20-13:45', tue: 'RD',          wed: 'RD',          thu: '12:00-20:30', fri: '14:00-22:30', sat: '14:30-22:30' },
    15: { sun: '14:30-22:30', mon: '13:30-22:00', tue: 'RD',          wed: '13:30-22:00', thu: '13:30-22:00', fri: '13:30-22:00', sat: '15:00-23:55' },
    16: { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    17: { sun: '15:15-23:25', mon: '15:45-23:55', tue: '15:45-23:55', wed: 'RD',          thu: '15:45-23:55', fri: '15:45-23:55', sat: 'RD'          },
    18: { sun: 'RD',          mon: '14:00-22:30', tue: '14:00-22:30', wed: 'RD',          thu: 'RD',          fri: '06:20-13:45', sat: '06:20-14:50' },
    19: { sun: 'RD',          mon: 'RD',          tue: '13:30-22:00', wed: '13:30-22:00', thu: '13:30-22:00', fri: '13:30-22:00', sat: '14:00-22:30' },
    20: { sun: 'RD',          mon: 'RD',          tue: '06:20-13:35', wed: '07:30-16:00', thu: '07:30-16:00', fri: '07:30-16:00', sat: '06:20-14:50' },
    21: { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    22: { sun: '07:15-15:45', mon: '07:30-16:00', tue: '07:30-16:00', wed: 'RD',          thu: 'RD',          fri: '07:30-16:00', sat: '08:00-16:30' },
    23: { sun: '09:00-18:00', mon: 'RD',          tue: '06:20-13:45', wed: '06:20-14:20', thu: '06:20-13:35', fri: '06:20-14:20', sat: 'RD'          },
    24: { sun: 'RD',          mon: '06:20-14:20', tue: '06:20-14:20', wed: '06:20-13:35', thu: '06:20-13:45', fri: 'RD',          sat: 'RD'          },
    25: { sun: '14:30-22:30', mon: '13:30-22:00', tue: '14:00-22:30', wed: 'RD',          thu: 'RD',          fri: '12:00-20:30', sat: '14:00-22:30' },
    26: { sun: '15:15-23:25', mon: '14:00-22:30', tue: 'RD',          wed: '14:00-22:30', thu: '14:00-22:30', fri: '15:45-23:55', sat: '15:15-23:55' },
};

// CEA — bilingual, 8 weeks.
export const bilingualRoster = {
    1: { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    2: { sun: 'OFF',         mon: 'RD',          tue: 'RD',          wed: '15:00-23:30', thu: '15:00-23:30', fri: '15:00-23:30', sat: '14:25-23:55' },
    3: { sun: '15:25-23:25', mon: 'RD',          tue: 'RD',          wed: 'RD',          thu: '07:00-16:00', fri: '08:00-17:00', sat: '08:00-14:30' },
    4: { sun: 'OFF',         mon: '07:00-16:00', tue: '07:00-16:00', wed: '07:00-16:00', thu: 'RD',          fri: 'RD',          sat: '07:00-15:00' },
    5: { sun: 'OFF',         mon: '12:00-21:00', tue: '12:00-21:00', wed: '12:00-21:00', thu: '12:00-21:00', fri: '12:00-21:00', sat: 'RD'          },
    6: { sun: '07:55-15:55', mon: '15:00-23:30', tue: '15:00-23:30', wed: 'RD',          thu: '08:00-17:00', fri: '07:00-16:00', sat: '08:30-17:00' },
    7: { sun: 'OFF',         mon: '08:00-17:00', tue: '08:00-17:00', wed: '08:00-17:00', thu: 'RD',          fri: 'RD',          sat: 'RD'          },
    8: { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
};

// Fixed rosters: one constant week each. `currentWeek` selects WHICH pattern a member sits on; it does not advance.
//   (Who sits on each pattern is roster-member-data.js, and only there: a list here drifts.)
//   1 — 12:00–19:00 Mon–Fri, RD weekends.
//   2 — 09:00–16:00 Mon–Fri, RD weekends: for a new starter's line or anyone temporarily off a rotating link (through
//       rosterChanges).
//   3 — TRAINING, NO TIMES: 'TRG' Mon–Fri, RD weekends (owner decision: "Training flavour with no shift times"), for a
//       new starter's initial training (OTHER_DAYS.md). A BARE 'TRG' and nothing else: `validateRosterPatterns` refuses
//       a Sunday, an 'RDW' marker or times. Pay is unchanged by it: contracted hours come from the grade, never the
//       pattern.
//       A 'TRG' day is WORKED (`isWorkedShift`), but earns no day in lieu on a bank holiday: a Dispatcher's days in
//       lieu are the roster clerks' figure, `lieuDays` (al-contract.js).
//   4 — 09:00–16:00 Mon–Fri, RD weekends, and a REST DAY ON EVERY BANK HOLIDAY (owner decision): a placeholder line for
//       somebody off a rotating link for the time being. A pattern of its own, not an edit to 2, whose people work bank
//       holidays. FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS, below.
export const fixedRoster = {
    1: { sun: 'RD', mon: '12:00-19:00', tue: '12:00-19:00', wed: '12:00-19:00', thu: '12:00-19:00', fri: '12:00-19:00', sat: 'RD' },
    2: { sun: 'RD', mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00', thu: '09:00-16:00', fri: '09:00-16:00', sat: 'RD' },
    3: { sun: 'RD', mon: 'TRG',         tue: 'TRG',         wed: 'TRG',         thu: 'TRG',         fri: 'TRG',         sat: 'RD' },
    4: { sun: 'RD', mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00', thu: '09:00-16:00', fri: '09:00-16:00', sat: 'RD' },
};

/**
 * The fixed patterns on which a bank holiday is a REST DAY, whatever its weekday says: a week of seven cells cannot say
 * it. Read in `getPatternShift` (roster-data.js), where every pattern is, so the Calendar, Team Week, Admin's grid and
 * the Christmas rules (nobody on the line is due at work on 25 December) all see the same day off.
 * IN FORCE, LIKE A PATTERN: adding a number here redraws every past bank holiday of everyone on that pattern, so
 * `roster-data.test.mjs` pins the list. A line that changes how it treats bank holidays is a new pattern and a dated
 * `rosterChanges` entry.
 */
export const FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS = Object.freeze([4]);

// CES (Customer Experience Supervisor), 10 weeks.
// Weeks 4 and 9 are Spare all week; weeks 5 and 10 open with a rostered Sunday, then Spare to Thursday.
export const cesRoster = {
    1:  { sun: 'RD',          mon: 'RD',          tue: 'RD',          wed: '05:40-14:30', thu: '06:20-15:30', fri: '05:40-14:30', sat: '05:40-15:00' },
    2:  { sun: 'RD',          mon: '06:20-15:30', tue: '05:40-14:30', wed: '06:20-15:30', thu: '05:40-14:30', fri: 'RD',          sat: 'RD'          },
    3:  { sun: '07:15-15:30', mon: '05:40-14:30', tue: '06:20-15:30', wed: 'RD',          thu: 'RD',          fri: '06:20-15:30', sat: '06:20-15:00' },
    4:  { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    5:  { sun: '07:15-15:30', mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'RD',          sat: 'RD'          },
    6:  { sun: 'RD',          mon: 'RD',          tue: 'RD',          wed: '14:30-23:45', thu: '15:30-00:30', fri: '14:30-23:45', sat: '15:00-23:55' },
    7:  { sun: 'RD',          mon: '15:30-00:30', tue: '14:30-23:45', wed: '15:30-00:30', thu: '14:30-23:45', fri: 'RD',          sat: 'RD'          },
    8:  { sun: '15:30-23:45', mon: '14:30-23:45', tue: '15:30-00:30', wed: 'RD',          thu: 'RD',          fri: '15:30-01:30', sat: '15:00-00:30' },
    9:  { sun: 'SPARE',       mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: 'SPARE'       },
    10: { sun: '15:30-00:30', mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'RD',          sat: 'RD'          },
};

// Dispatcher, 10 weeks. Source: MYB Dispatch Base Roster PDF, week starting 01/02/26.
// Row 2 is a rest week; row 7 rests Mon–Sat after a rostered Sunday (uncontracted overtime, shown as worked, as
// CEA/CES). Row 9 Mon–Fri: Dia SP (Spare diagram), shown as SPARE; its Sunday and Saturday have fixed times.
// Overnight shifts (e.g. 22:30-07:00) sit on the day they start.
export const dispatcherRoster = {
    1:  { sun: '22:00-07:00', mon: '22:30-07:00', tue: '22:30-07:00', wed: '22:30-07:00', thu: '22:30-07:00', fri: '22:30-07:00', sat: '22:30-09:00' },
    2:  { sun: 'RD',          mon: 'RD',          tue: 'RD',          wed: 'RD',          thu: 'RD',          fri: 'RD',          sat: 'RD'          },
    3:  { sun: '15:00-22:00', mon: '14:00-20:30', tue: '14:00-20:30', wed: '14:00-20:30', thu: '14:00-20:30', fri: '14:00-20:30', sat: 'RD'          },
    4:  { sun: 'RD',          mon: '07:00-14:30', tue: '07:00-14:30', wed: '07:00-14:30', thu: '07:00-14:30', fri: '07:00-14:30', sat: '07:00-15:00' },
    5:  { sun: '09:00-15:00', mon: '14:30-22:30', tue: '14:30-22:30', wed: '14:30-22:30', thu: '14:30-22:30', fri: '14:30-22:30', sat: 'RD'          },
    6:  { sun: 'RD',          mon: '08:00-15:30', tue: '08:00-15:30', wed: '08:00-15:30', thu: '08:00-15:30', fri: '08:00-15:30', sat: '14:30-22:30' },
    7:  { sun: '15:30-22:30', mon: 'RD',          tue: 'RD',          wed: 'RD',          thu: 'RD',          fri: 'RD',          sat: 'RD'          },
    8:  { sun: 'RD',          mon: '06:45-14:15', tue: '06:45-14:15', wed: '06:45-14:15', thu: '06:45-14:15', fri: '06:45-14:15', sat: '07:30-15:30' },
    9:  { sun: '09:30-15:30', mon: 'SPARE',       tue: 'SPARE',       wed: 'SPARE',       thu: 'SPARE',       fri: 'SPARE',       sat: '15:00-23:00' },
    10: { sun: 'RD',          mon: '15:30-00:00', tue: '15:30-00:00', wed: '15:30-00:00', thu: '15:30-00:00', fri: '15:30-00:00', sat: 'RD'          },
};
