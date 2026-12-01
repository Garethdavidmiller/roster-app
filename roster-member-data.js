// @ts-check
// MYB Roster — Team Member Data
// Pure data: the roster's PEOPLE — one entry per member, and nothing else. No logic, no imports.
// Re-exported by roster-data.js, which is where every consumer still reads `teamMembers` from.
//
// Its own file for the same reason roster-cycle-data.js is: this is the one table in the app whose
// length tracks HEADCOUNT rather than behaviour. A new starter is an entry here, somebody going is a flag
// here, and neither is a change to how anything works — so a size guard on roster-data.js was
// measuring the size of the station, and crossed on hiring rather than on complexity.
//
// ⚠️ WORLD-READABLE. This file is served from both origins with no session, no PIN and no token —
// see the classification argument on `teamMembers` in CLAUDE.md and AUTH_AND_SESSIONS.md → "Public by decision". A field added
// here is PUBLISHED the moment it ships; anything a stranger should not read belongs in Firestore
// behind a claim. `public-data-classification.test.mjs` fails on an unclassified field.
//
// ⚠️ ITS COMMENTS ARE PUBLISHED TOO. A comment here states only the technical rule its row needs — a
// reference-anchored `currentWeek`, an entry never to delete, a shared fixed pattern — and nothing about
// the person: no dates, no history, no quotes, no leave figures or where they came from. The reasons
// behind a row live outside this file, never in a served one.
// `public-data-classification.test.mjs` fails on a comment that breaks this.

//
// Member object shape:
//   name           {string}  Display name
//   currentWeek    {number}  Week number this member is on as of the reference date for their rosterType
//   rosterType     {string}  'main' | 'bilingual' | 'fixed' | 'ces' | 'dispatcher'
//   role           {string}  'CEA' | 'CES' | 'Dispatcher' | 'Management' | 'Other Staff' — the grade NOW; controls dropdown grouping
//   roleHistory    {Array}   Optional. Earlier grades, oldest first: { role, until: Date } — `until` is the
//                            LAST day (midnight, inclusive). Read through roleOn/rolesInRange
//                            (roster-roles.js); a year's leave through allowanceRole (al-contract.js).
//   hidden         {boolean} Optional. true = vacancy/removed; excluded from dropdown, data preserved.
//                            A hidden roster row is KEPT, so its past shifts, overrides and any frozen
//                            Overtime week still resolve (the offboarding skill). Two rows may share one
//                            anchor when one of them is hidden: never "fix" either.
//   managerOnly    {boolean} Optional. true = management/clerk login; hidden from staff selector; appears in login dropdown under "Management" group
//   otherStaff     {boolean} Optional. true = an "Other Staff" login: somebody with no roster of their
//                            own and no manager or admin rights, who signs in with their own password and sees what the
//                            retired staff PIN showed (everyone's roster, read-only; Trains; the Huddle and the documents) plus their
//                            own Settings. Always with `role: 'Other Staff'` and `hidden: true`; never on a role list
//                            (validateTeamMembers refuses either). Like a manager's row, it is removed when they go.
//   permanentShift {string}  Optional. 'early' | 'late' — overrides badge colour on worked days,
//                            suppresses shift time. Remove to restore normal roster display.
//   bilingualContract {boolean} Optional. A CEA on a BILINGUAL CONTRACT: the bilingual allowance, not the
//                            CEA one (al-contract.js). The contract, never the line — a plain CEA is often on
//                            a bilingual line, and then carries no flag.
//   startDate      {Date}    Optional. First day — `new Date(year, month-1, day)`, midnight, no time.
//                            Every date before it reads RD.
//   proRatedAL     {Object}  Optional. { <year>: days } — the joining year's leave, TRANSCRIBED, never
//                            calculated: do not "correct" a figure back to a day-count from `startDate`
//                            (the /new-starter skill says where it comes from). For a Dispatcher it
//                            replaces only the BASE; `lieuDays` are still added on top (al-contract.js).
//                            A promotion keeps the joining year's figure; from the next year the
//                            allowance is the grade held at the year's end (`allowanceRole`).
//   lieuDays       {Object}  Optional, a Dispatcher only. { <year>: days } — the days in lieu for bank
//                            holidays worked, TRANSCRIBED as credited, never counted by the app
//                            (al-contract.js); added to the Dispatcher base (or the joining year's
//                            proRatedAL). Leave out a worked Boxing Day: the app adds its own day for
//                            that, every grade alike.
//   noProRate      {boolean} Optional. A return on full-year terms: startDate still hides the days
//                            before it, but pay and leave are the whole year's.
//   rosterChanges  {Array}   Optional. Scheduled roster moves, e.g. a new starter on a
//                            temporary fixed pattern who later joins a rotating link.
//                            Each entry: { from: Date, rosterType, currentWeek }. From `from`
//                            (midnight, inclusive) onward the member follows that rosterType/
//                            currentWeek instead of the base fields. Must be sorted ascending
//                            by `from`; the latest entry whose `from` ≤ date wins. Resolved by
//                            resolveMemberRoster() — getBaseShift/getWeekNumberForDate apply it
//                            automatically, so no call site needs special handling.
//                            NEVER DELETE OR EDIT an entry once a day has been drawn from it: that
//                            redraws every date since. End or change a move by ADDING an entry.
//                            For a rotating target, `currentWeek` is REFERENCE-ANCHORED — the line at
//                            that roster type's reference Sunday (CONFIG.*_ROSTER_REFERENCE_DATE), set
//                            as a base `currentWeek` would be — never the line shown on `from`
//                            (.claude/rules/roster-data.md). For a fixed target it picks the pattern.
//
// Fixed patterns (roster-cycle-data.js): 2 is Mon–Fri 09:00–16:00; 3 is training with no times, Mon–Fri;
// 4 is pattern 2's hours on a placeholder line that rests on bank holidays. A fixed pattern is SHARED:
// change its hours and you change every row on it. Hours of one person's own need a pattern of their own.

export const teamMembers = [
    { name: 'L. Springer',             currentWeek: 1,  rosterType: 'main',       role: 'CEA' },
    { name: 'A. Hared',                currentWeek: 2,  rosterType: 'main',       role: 'CEA' },
    { name: 'G. Miller',               currentWeek: 3,  rosterType: 'main',       role: 'CEA' },
    { name: 'M. Robson',               currentWeek: 4,  rosterType: 'main',       role: 'CEA' },
    { name: 'J. Davies',               currentWeek: 5,  rosterType: 'main',       role: 'CEA', startDate: new Date(2026, 4, 5), proRatedAL: { 2026: 20 } },
    { name: 'I. Cooper',               currentWeek: 6,  rosterType: 'main',       role: 'CEA' },
    { name: 'A. Panchal',              currentWeek: 7,  rosterType: 'main',       role: 'CEA' },
    { name: 'C. Francisco-Charles',    currentWeek: 8,  rosterType: 'main',       role: 'CEA' },
    { name: 'O. Mylla',                currentWeek: 9,  rosterType: 'main',       role: 'CEA' },
    // The base is main wk10 until the move onto fixed pattern 4 — SHARED with S. Faure and A. Atkins.
    // Never delete the entry; end the move by adding one. Leave follows the contract, not the line.
    { name: 'S. Boyle',                currentWeek: 10, rosterType: 'main',       role: 'CEA',
      rosterChanges: [{ from: new Date(2026, 5, 28), rosterType: 'fixed', currentWeek: 4 }] },
    { name: 'L. Atrakimaviciene',      currentWeek: 11, rosterType: 'main',       role: 'CEA' },
    { name: 'J. Haque',                currentWeek: 12, rosterType: 'main',       role: 'CEA' },
    { name: 'R. Frimpong',             currentWeek: 13, rosterType: 'main',       role: 'CEA', hidden: true },
    // `proRatedAL` is transcribed, not derived from `startDate`: pinned in roster-data.test.mjs.
    { name: 'M. Okeke',                currentWeek: 13, rosterType: 'main',       role: 'CEA', startDate: new Date(2026, 3, 20), proRatedAL: { 2026: 24 } },
    { name: 'N. Tuck',                 currentWeek: 14, rosterType: 'main',       role: 'CEA' },
    { name: 'R. Forrester-Blackstock', currentWeek: 15, rosterType: 'main',       role: 'CEA' },
    { name: 'S. Langley',              currentWeek: 16, rosterType: 'main',       role: 'CEA' },
    { name: 'S. Silva',                currentWeek: 17, rosterType: 'main',       role: 'CEA' },
    { name: 'J. Sumaili',              currentWeek: 18, rosterType: 'main',       role: 'CEA' },
    { name: 'T. Bibi',                 currentWeek: 19, rosterType: 'main',       role: 'CEA' },
    { name: 'T. Nsuala',               currentWeek: 20, rosterType: 'main',       role: 'CEA' },
    { name: 'D. Irvine',               currentWeek: 3,  rosterType: 'bilingual',  role: 'CEA', bilingualContract: true },
    { name: 'T. Gherbi',               currentWeek: 6,  rosterType: 'bilingual',  role: 'CEA', bilingualContract: true },
    { name: 'C. Reen',                 currentWeek: 1,  rosterType: 'fixed',      role: 'CEA' },
    // K. Jedlinski's row is with the CES, below.

    // Training on fixed pattern 2 as the BASE roster, then the bilingual link. `currentWeek: 5` there is
    // REFERENCE-ANCHORED (one above T. Gherbi's 6), not a line number. No `bilingualContract`: a CEA
    // contract on a bilingual line has the CEA allowance. Shares its anchor with M. Laurencin's row on
    // purpose (this one is hidden).
    { name: 'I. Melikian',             currentWeek: 2,  rosterType: 'fixed',      role: 'CEA', hidden: true,
      startDate: new Date(2026, 7, 10), proRatedAL: { 2026: 13 },
      rosterChanges: [{ from: new Date(2026, 8, 13), rosterType: 'bilingual', currentWeek: 5 }] },

    // Training on fixed pattern 3 (no times) as the BASE roster, then two moves. The bilingual
    // `currentWeek: 7` is REFERENCE-ANCHORED (T. Gherbi's 6, plus one); the main `currentWeek: 10` is
    // the anchor K. Jedlinski held on that line. No `bilingualContract`: the CEA allowance.
    { name: 'M. Campbell',             currentWeek: 3,  rosterType: 'fixed',      role: 'CEA',
      startDate: new Date(2026, 8, 20), proRatedAL: { 2026: 9 },
      rosterChanges: [{ from: new Date(2026, 10, 8), rosterType: 'bilingual', currentWeek: 7 },
                      { from: new Date(2026, 10, 22), rosterType: 'main', currentWeek: 10 }] },

    // Training on fixed pattern 3 (no times) as the BASE roster, then the bilingual link. `currentWeek: 5`
    // there is REFERENCE-ANCHORED (T. Gherbi's 6, minus one), not the line shown on the day of the move;
    // it shares that anchor with I. Melikian's hidden row on purpose. A later move (the new CEA link) is
    // a `rosterChanges` entry ADDED then, never an edit to this one. No `bilingualContract`.
    { name: 'M. Laurencin',            currentWeek: 3,  rosterType: 'fixed',      role: 'CEA',
      startDate: new Date(2026, 9, 19), proRatedAL: { 2026: 6 },
      rosterChanges: [{ from: new Date(2026, 10, 29), rosterType: 'bilingual', currentWeek: 5 }] },

    // Dispatchers — a `CONFIG.DISPATCHER_ROSTER_WEEKS`-week rotating cycle, anchored at
    // CONFIG.DISPATCHER_ROSTER_REFERENCE_DATE; currentWeek is each person's row on that date.
    { name: 'D. Minto',                currentWeek: 1,  rosterType: 'dispatcher', role: 'Dispatcher', lieuDays: { 2026: 2 } },
    { name: 'A. Targanov',             currentWeek: 2,  rosterType: 'dispatcher', role: 'Dispatcher' },
    { name: 'S. Warman',               currentWeek: 3,  rosterType: 'dispatcher', role: 'Dispatcher', hidden: true }, // shares its anchor with J. Bangi's row on purpose
    // The base describes the line before the move onto fixed pattern 4 — SHARED with S. Boyle and
    // A. Atkins. Never delete the entry: that redraws every date since. End the move by adding one.
    { name: 'S. Faure',                currentWeek: 4,  rosterType: 'dispatcher', role: 'Dispatcher',
      rosterChanges: [{ from: new Date(2026, 5, 29), rosterType: 'fixed', currentWeek: 4 }] },
    { name: 'L. Szpejer',              currentWeek: 5,  rosterType: 'dispatcher', role: 'Dispatcher' },
    { name: 'K. Porter',               currentWeek: 6,  rosterType: 'dispatcher', role: 'Dispatcher' },
    { name: 'A. Murray',               currentWeek: 7,  rosterType: 'dispatcher', role: 'Dispatcher', lieuDays: { 2026: 2 } },
    { name: 'S. Clarke',               currentWeek: 8,  rosterType: 'dispatcher', role: 'Dispatcher' },
    // The base describes the line before the move onto fixed pattern 4 — SHARED with S. Faure and
    // S. Boyle, not a pattern of his own. Never delete the entry: that redraws every date since.
    { name: 'A. Atkins',               currentWeek: 9,  rosterType: 'dispatcher', role: 'Dispatcher', lieuDays: { 2026: 2 },
      rosterChanges: [{ from: new Date(2026, 10, 15), rosterType: 'fixed', currentWeek: 4 }] },
    { name: 'K. Yeboah',               currentWeek: 10, rosterType: 'dispatcher', role: 'Dispatcher' },

    // Training on fixed pattern 2 as the BASE roster — so the calendar is right whether or not the
    // training days are recorded — then the link. `currentWeek: 4` there is REFERENCE-ANCHORED: the
    // value S. Faure's base carries, i.e. her line.
    { name: 'B. Toth',                 currentWeek: 2,  rosterType: 'fixed',      role: 'Dispatcher',
      startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 11 },
      rosterChanges: [{ from: new Date(2026, 6, 20), rosterType: 'dispatcher', currentWeek: 4 }] },

    // Training on fixed pattern 3 (no times) as the BASE roster, then the link. `currentWeek: 3` there is
    // REFERENCE-ANCHORED (A. Targanov's 2, plus one), not the line shown on the day of the move.
    { name: 'J. Bangi',                currentWeek: 3,  rosterType: 'fixed',      role: 'Dispatcher',
      startDate: new Date(2026, 9, 5), proRatedAL: { 2026: 5 },
      rosterChanges: [{ from: new Date(2026, 10, 8), rosterType: 'dispatcher', currentWeek: 3 }] },

    // Training on fixed pattern 3 (no times) as the BASE roster, then the link. `currentWeek: 9` there is
    // REFERENCE-ANCHORED — A. Atkins's own base value — not the line shown on the day of the move.
    { name: 'A. Guinea',               currentWeek: 3,  rosterType: 'fixed',      role: 'Dispatcher',
      startDate: new Date(2026, 9, 5), proRatedAL: { 2026: 5 },
      rosterChanges: [{ from: new Date(2026, 10, 15), rosterType: 'dispatcher', currentWeek: 9 }] },

    // CES — Customer Experience Supervisors (anchored at CONFIG.CES_ROSTER_REFERENCE_DATE)
    { name: 'F. Mohamed',              currentWeek: 1,  rosterType: 'ces',        role: 'CES' },
    { name: 'P. Lloyd',                currentWeek: 2,  rosterType: 'ces',        role: 'CES' },
    { name: 'P. Prashanthan',          currentWeek: 3,  rosterType: 'ces',        role: 'CES' },
    // `currentWeek: 4` is REFERENCE-ANCHORED. Not 5: that is G. Rotaru's anchor, and two visible rows on
    // one anchor draw the same turns every week. noProRate: pay and leave are full-year.
    { name: 'B. Khalil',               currentWeek: 4,  rosterType: 'ces',        role: 'CES', startDate: new Date(2026, 5, 9), noProRate: true, hidden: true },
    { name: 'G. Rotaru',               currentWeek: 5,  rosterType: 'ces',        role: 'CES' },
    { name: 'L. Webster',              currentWeek: 6,  rosterType: 'ces',        role: 'CES' },
    { name: 'Z. Lewis',                currentWeek: 7,  rosterType: 'ces',        role: 'CES', hidden: true },
    { name: 'M. Bowler',               currentWeek: 8,  rosterType: 'ces',        role: 'CES' },
    // Three phases, each a dated move: fixed pattern 2; the main link on wk10; then the CES link, where
    // `currentWeek: 9` is REFERENCE-ANCHORED — W. Cummings's own base value — not the week shown that day.
    // The row sits among the CES because every list draws a grade in this file's order.
    // ⚠️ `role` is the grade NOW: the pickers, Team Week and the roster import's name lists read it as of
    // the release, past weeks included (OPERATIONS_REFERENCE.md → "A member changes grade"). `roleHistory`
    // dates the grade before it for anything that must know the grade on a day, through `roleOn`.
    { name: 'K. Jedlinski',            currentWeek: 2,  rosterType: 'fixed',      role: 'CES',
      startDate: new Date(2026, 5, 3), proRatedAL: { 2026: 18 },
      roleHistory: [{ role: 'CEA', until: new Date(2026, 10, 21) }],
      rosterChanges: [{ from: new Date(2026, 5, 28), rosterType: 'main', currentWeek: 10 },
                      { from: new Date(2026, 10, 22), rosterType: 'ces', currentWeek: 9 }] },
    { name: 'S. Horsman',              currentWeek: 10, rosterType: 'ces',        role: 'CES' },

    // Management & clerks — login-only accounts; no roster of their own (so no startDate or proRatedAL);
    // hidden from the staff selector. They can view and edit all staff data via admin.html but cannot
    // access upload or auth setup features.
    { name: 'D. Watts',   currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'D. Harris',  currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'S. Gumbo',   currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'N. Bedingfield', currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'H. Croft',   currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'N. Sobers',  currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    // Unlike the rows above, the base fields are REAL: `ces`, anchor 9, is the line this member worked, so
    // a past day reads against the right shifts, and roster-data.test.mjs checks K. Jedlinski's CES days
    // against it. `managerOnly` takes the row off every staff list, past dates included, because the lists
    // read `role`, the grade NOW; `roleHistory` keeps the earlier grade for `roleOn`. Manager access is
    // `CONFIG.MANAGER_NAMES`; it starts at the next Operations → Set up accounts and a fresh sign-in.
    { name: 'W. Cummings', currentWeek: 9, rosterType: 'ces', role: 'Management', hidden: true, managerOnly: true,
      roleHistory: [{ role: 'CES', until: new Date(2026, 10, 21) }] },

    // Other Staff — login-only accounts with no roster and no manager or admin rights: they see what the
    // retired staff PIN showed, under their own name. One row each, in this shape:
    //   { name: 'A. Surname', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true },
    { name: 'S. Fayombo',       currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true },
    { name: 'K. Matuseviciute', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true },
    // Then `npm run generate:roster-members`, and once the functions deploy has finished, Operations → Set up accounts.
];
