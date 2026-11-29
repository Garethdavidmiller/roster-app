// @ts-check
// MYB Roster — Team Member Data
// Pure data: the roster's PEOPLE — one entry per member, and nothing else. No logic, no imports.
// Re-exported by roster-data.js, which is where every consumer still reads `teamMembers` from.
//
// Its own file for the same reason roster-cycle-data.js is: this is the one table in the app whose
// length tracks HEADCOUNT rather than behaviour. A new starter is an entry here, a leaver is a flag
// here, and neither is a change to how anything works — so a size guard on roster-data.js was
// measuring the size of the station, and crossed on hiring rather than on complexity.
//
// ⚠️ WORLD-READABLE. This file is served from both origins with no session, no PIN and no token —
// see the classification argument on `teamMembers` in CLAUDE.md and AUTH_AND_SESSIONS.md → "Public by decision". A field added
// here is PUBLISHED the moment it ships; anything a stranger should not read belongs in Firestore
// behind a claim. `public-data-classification.test.mjs` fails on an unclassified field.

//
// Member object shape:
//   name           {string}  Display name
//   currentWeek    {number}  Week number this member is on as of the reference date for their rosterType
//   rosterType     {string}  'main' | 'bilingual' | 'fixed' | 'ces' | 'dispatcher'
//   role           {string}  'CEA' | 'CES' | 'Dispatcher' | 'Management' | 'Other Staff' — the grade NOW; controls dropdown grouping
//   roleHistory    {Array}   Optional. Earlier grades, oldest first: { role, until: Date } — `until` is the
//                            LAST day (midnight, inclusive). Read through roleOn/rolesInRange
//                            (roster-roles.js); a year's leave through allowanceRole (al-contract.js).
//   hidden         {boolean} Optional. true = vacancy/removed; excluded from dropdown, data preserved
//   managerOnly    {boolean} Optional. true = management/clerk login; hidden from staff selector; appears in login dropdown under "Management" group
//   otherStaff     {boolean} Optional. true = an "Other Staff" login (owner, 23 Nov 2026): somebody with no roster of their
//                            own and no manager or admin rights, who signs in with their own password and sees what the
//                            retired staff PIN showed (everyone's roster, read-only; Trains; the Huddle and the documents) plus their
//                            own Settings. Always with `role: 'Other Staff'` and `hidden: true`; never on a role list
//                            (validateTeamMembers refuses either). Like a manager's row, it is removed when they leave.
//   permanentShift {string}  Optional. 'early' | 'late' — overrides badge colour on worked days,
//                            suppresses shift time. Remove to restore normal roster display.
//   bilingualContract {boolean} Optional. A CEA on a BILINGUAL CONTRACT: 34 days' leave, not 32. The
//                            contract, never the line — a plain CEA is often on a bilingual line.
//   startDate      {Date}    Optional. First day — `new Date(year, month-1, day)`, midnight, no time.
//                            Every date before it reads RD.
//   proRatedAL     {Object}  Optional. { <year>: days } — the joining year's leave, TRANSCRIBED from
//                            the clerks' workbook, never calculated (/new-starter).
//   lieuDays       {Object}  Optional, a Dispatcher only. { <year>: days } — the days in lieu for bank
//                            holidays worked, as the roster clerks credit them, TRANSCRIBED from their
//                            workbook; added to the 22 (or the joining year's proRatedAL). The app no
//                            longer counts them (owner, 29 Nov 2026; al-contract.js). Leave out a worked
//                            Boxing Day: the app adds its own day for that, every grade alike.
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
    // Moves off the main link on Sun 28 Jun 2026, through rosterChanges, onto the placeholder line
    // `fixedRoster[4]`: 09:00–16:00 Mon–Fri, weekends RD, and every bank holiday a rest day (owner,
    // 13 Nov 2026). The base stays main wk10 until then (the slot after O. Mylla: K. Jedlinski's from
    // 28 Jun, M. Campbell's from 22 Nov 2026). Leave follows the contract, not the line, so the move
    // changes none of it. To END the move, ADD a `rosterChanges` entry dated from the day it ends, onto
    // whichever line she takes. Never delete this one: that redraws every date since 28 Jun 2026 as wk10.
    // Until v26.01 the entry pointed at `fixedRoster[2]`: the same hours, but a pattern that WORKS bank
    // holidays. Pointing it at 4 redrew only the bank holidays since 28 Jun, as the rest days they were.
    // NOTE `fixedRoster[4]` is shared with S. Faure and A. Atkins (below): change its hours and you change all three.
    { name: 'S. Boyle',                currentWeek: 10, rosterType: 'main',       role: 'CEA',
      rosterChanges: [{ from: new Date(2026, 5, 28), rosterType: 'fixed', currentWeek: 4 }] },
    { name: 'L. Atrakimaviciene',      currentWeek: 11, rosterType: 'main',       role: 'CEA' },
    { name: 'J. Haque',                currentWeek: 12, rosterType: 'main',       role: 'CEA' },
    { name: 'R. Frimpong',             currentWeek: 13, rosterType: 'main',       role: 'CEA', hidden: true },
    // The next row's `proRatedAL` is AGREED (owner, 6 Sep 2026), not derived from `startDate`: it
    // differs from a day-count for a reason this public file does not record. Do not "correct" it
    // back to the formula. Pinned in roster-data.test.mjs.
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
    // K. Jedlinski — a CEA from 3 Jun 2026 to 21 Nov 2026, now a CES: the row is with the CES, below.

    // I. Melikian — started Mon 10 Aug 2026, in two phases. Phase 1 (to 12 Sep): initial training,
    // which is `fixedRoster[2]` (Mon–Fri 09:00–16:00) as the BASE roster rather than overrides — the
    // pattern a Dispatcher starter used before him, and its 7-hour day is what the pay calculator reads.
    // Phase 2 (from Sun 13 Sep): the BILINGUAL link on line 3, one above T. Gherbi.
    // Two things here are easy to "correct" and must not be:
    //   · `currentWeek: 5` is REFERENCE-ANCHORED, not a line number — BL week 5 at the 15 Feb 2026
    //     bilingual reference Sunday is what resolves to line 3 on 13 Sep. Writing 3 shifts him two.
    //   · NO `bilingualContract` flag, deliberately: a CEA CONTRACT on a bilingual LINE has the CEA
    //     allowance. That is the case the field's own comment describes.
    // `proRatedAL` is TRANSCRIBED from the clerk's workbook (read 8 Sep 2026); re-read the book, never
    // recompute.
    // LEFT by 6 Nov 2026 (owner) — his bilingual line, one above T. Gherbi, was a vacancy until M. Laurencin
    // took it from Sun 29 Nov 2026 (below): the two rows share the line ON PURPOSE, so never "fix" one. Row kept,
    // `hidden`, so his past shifts and everything recorded on them still resolve (the /leaver skill).
    { name: 'I. Melikian',             currentWeek: 2,  rosterType: 'fixed',      role: 'CEA', hidden: true,
      startDate: new Date(2026, 7, 10), proRatedAL: { 2026: 13 },
      rosterChanges: [{ from: new Date(2026, 8, 13), rosterType: 'bilingual', currentWeek: 5 }] },

    // M. Campbell — started Sun 20 Sep 2026, the I. Melikian pattern. The date is the clerks'
    // workbook's ("STARTED ON 20/09", read 8 Nov 2026), which the owner asked the app to follow; it
    // had Tue 22 Sep, so Mon 21 Sep became her first training day. Phase 1 (to Sat 7 Nov): initial
    // training Monday to Friday, which is `fixedRoster[3]` as the BASE roster — TRAINING WITH NO
    // TIMES (owner, 6 Nov 2026: "show Other (Training flavour) with no shift times from her start
    // date Monday to Friday until Friday 6th of November"). She joined at v25.38 on `fixedRoster[2]`,
    // 09:00–16:00, which drew every training day as a timed shift. Phase 2
    // (from Sun 8 Nov): the BILINGUAL link one line BELOW T. Gherbi — `currentWeek: 7` is
    // REFERENCE-ANCHORED (T. Gherbi's 6, plus one), not the line she is on that week.
    // A CEA contract on a bilingual line, so no `bilingualContract` flag: the CEA allowance.
    // `proRatedAL` is TRANSCRIBED from the clerks' workbook (read 8 Nov 2026) — and NOT from its
    // `AL allowance` column, which the clerks leave at the full grade figure for a joiner; they carry
    // the reduction in the next column (AL_WORKBOOK.md §5). Re-read the book, never recompute.
    // Phase 3 (from Sun 22 Nov 2026, owner, 13 Nov): the MAIN CEA link on the line K. Jedlinski leaves
    // that day to become a CES. `currentWeek: 10` is REFERENCE-ANCHORED — the anchor K. Jedlinski held
    // from 28 Jun, the slot after O. Mylla. The bilingual line M. Campbell leaves is a vacancy from then.
    // The contract does not change, so neither does the leave.
    { name: 'M. Campbell',             currentWeek: 3,  rosterType: 'fixed',      role: 'CEA',
      startDate: new Date(2026, 8, 20), proRatedAL: { 2026: 9 },
      rosterChanges: [{ from: new Date(2026, 10, 8), rosterType: 'bilingual', currentWeek: 7 },
                      { from: new Date(2026, 10, 22), rosterType: 'main', currentWeek: 10 }] },

    // M. Laurencin — starts Mon 19 Oct 2026, the clerks' workbook's date (owner, 29 Nov 2026: "change
    // Laurencin to the date confirmed in the workbook"; 5 Oct until then), the M. Campbell pattern. Phase 1 (to Fri 27 Nov):
    // initial training Monday to Friday, which is `fixedRoster[3]` as the BASE roster — TRAINING WITH
    // NO TIMES (owner, 27 Nov 2026: training 7 hours a day, shown as training with no times, as for
    // M. Campbell). Phase 2 (from Sun 29 Nov): the BILINGUAL link one line ABOVE T. Gherbi, the line
    // I. Melikian left — `currentWeek: 5` is REFERENCE-ANCHORED (T. Gherbi's 6, minus one), not the
    // line she is on that week (line 6 on 29 Nov, with T. Gherbi on 7). v27.09 put her above D. Irvine
    // (`currentWeek: 2`), an owner's slip corrected on 27 Nov 2026, before the move began, so the entry
    // was edited in place: no day had yet been drawn from it. She is due to join the new 26-line CEA link when
    // it starts; that move is a `rosterChanges` entry ADDED then, never an edit to this one.
    // A CEA contract on a bilingual line, so no `bilingualContract` flag: the CEA allowance.
    // `proRatedAL` is TRANSCRIBED from the clerks' workbook (the copy of 27 Nov 2026, read 29 Nov), the
    // highest authority on leave (owner, 29 Nov 2026): its `AL allowance` column holds the full 32, and
    // the next column takes 26 off with the comment `START DATE 19/10` (docs/AL_WORKBOOK.md §5), so 6.
    // It replaced a provisional day-count of 8, from 5 Oct; the start date below is that comment's.
    { name: 'M. Laurencin',            currentWeek: 3,  rosterType: 'fixed',      role: 'CEA',
      startDate: new Date(2026, 9, 19), proRatedAL: { 2026: 6 },
      rosterChanges: [{ from: new Date(2026, 10, 29), rosterType: 'bilingual', currentWeek: 5 }] },

    // Dispatchers — 10-week rotating cycle, reference week starting 01/02/26
    // currentWeek reflects each person's row in the base roster on that date
    // `lieuDays`: the roster clerks' annual-leave workbook (copy of 27 Nov 2026; owner's decision, 29 Nov 2026).
    { name: 'D. Minto',                currentWeek: 1,  rosterType: 'dispatcher', role: 'Dispatcher', lieuDays: { 2026: 2 } },
    { name: 'A. Targanov',             currentWeek: 2,  rosterType: 'dispatcher', role: 'Dispatcher' },
    { name: 'S. Warman',               currentWeek: 3,  rosterType: 'dispatcher', role: 'Dispatcher', hidden: true }, // left 10 Sep 2026 — the Dispatcher week-3 line was a vacancy until J. Bangi took it on 8 Nov 2026 (below). Row kept so his past shifts, overrides and any frozen Overtime week still resolve
    // S. Faure — moves off the rotating Dispatcher link on Mon 29 Jun 2026, through rosterChanges, onto
    // a placeholder line of her own: `fixedRoster[4]`, 09:00–16:00 Mon–Fri, weekends RD, and every bank
    // holiday a rest day (owner, 13 Nov 2026). B. Toth took her line 4. The base fields describe her line
    // BEFORE 29 Jun, so the weeks before then still display as rostered. To end the move, ADD a
    // `rosterChanges` entry dated from the change; deleting this one would redraw every date since
    // 29 Jun 2026.
    // Until v25.97 the entry pointed at `fixedRoster[2]`: the same hours, but a pattern that WORKS bank
    // holidays. Pointing it at 4 redrew only the bank holidays since 29 Jun, as the rest days they were.
    // NOTE `fixedRoster[4]` is shared with A. Atkins (below) and S. Boyle (above): change its hours and you change all three.
    { name: 'S. Faure',                currentWeek: 4,  rosterType: 'dispatcher', role: 'Dispatcher',
      rosterChanges: [{ from: new Date(2026, 5, 29), rosterType: 'fixed', currentWeek: 4 }] },
    { name: 'L. Szpejer',              currentWeek: 5,  rosterType: 'dispatcher', role: 'Dispatcher' },
    { name: 'K. Porter',               currentWeek: 6,  rosterType: 'dispatcher', role: 'Dispatcher' },
    // `lieuDays`: the roster clerks' annual-leave workbook (copy of 27 Nov 2026; owner's decision, 29 Nov 2026).
    { name: 'A. Murray',               currentWeek: 7,  rosterType: 'dispatcher', role: 'Dispatcher', lieuDays: { 2026: 2 } },
    { name: 'S. Clarke',               currentWeek: 8,  rosterType: 'dispatcher', role: 'Dispatcher' },
    // A. Atkins — moves off the rotating Dispatcher link on Sun 15 Nov 2026, through rosterChanges, onto
    // a placeholder line of his own: `fixedRoster[4]`, 09:00–16:00 Mon–Fri, weekends RD, and every bank
    // holiday a rest day (owner, 12 and 13 Nov 2026). A. Guinea takes his line, 9, the same day. The base
    // fields describe his line BEFORE 15 Nov, so the weeks before then still display as rostered. To end
    // the move, ADD a `rosterChanges` entry dated from the change; deleting this one would redraw every
    // date since 15 Nov 2026.
    // NOTE `fixedRoster[4]` is SHARED with S. Faure and S. Boyle (above): it is not a row of his own, and
    // changing its hours changes all three. Hours of his own need a pattern of his own.
    // `lieuDays`: the roster clerks' annual-leave workbook (copy of 27 Nov 2026; owner's decision, 29 Nov 2026).
    { name: 'A. Atkins',               currentWeek: 9,  rosterType: 'dispatcher', role: 'Dispatcher', lieuDays: { 2026: 2 },
      rosterChanges: [{ from: new Date(2026, 10, 15), rosterType: 'fixed', currentWeek: 4 }] },
    { name: 'K. Yeboah',               currentWeek: 10, rosterType: 'dispatcher', role: 'Dispatcher' },

    // B. Toth — started Mon 29 Jun 2026 on S. Faure's line (4), after THREE weeks of initial
    // training: Mon–Fri 09:00–16:00, nothing at weekends. That is exactly `fixedRoster[2]`, so the
    // training weeks are the BASE roster rather than fifteen overrides propping up a base that
    // would otherwise show turns he never worked — the calendar is right whether or not the
    // training days are ever recorded, and recording them only adds the 🏷️ Train badge on top.
    // He joins the link on Mon 20 Jul 2026. `currentWeek: 4` there is REFERENCE-ANCHORED (see
    // .claude/rules/roster-data.md) — the same value S. Faure carries, i.e. her line.
    // `proRatedAL` is TRANSCRIBED from the roster clerk's workbook, the authority for it (owner,
    // 6 Sep 2026), not a day-count. It replaces only the Dispatcher BASE: days in lieu the clerks credit
    // (`lieuDays`) are added on top by getALEntitlement (al-contract.js).
    { name: 'B. Toth',                 currentWeek: 2,  rosterType: 'fixed',      role: 'Dispatcher',
      startDate: new Date(2026, 5, 29), proRatedAL: { 2026: 11 },
      rosterChanges: [{ from: new Date(2026, 6, 20), rosterType: 'dispatcher', currentWeek: 4 }] },

    // J. Bangi — started Mon 5 Oct 2026, the M. Campbell pattern. Phase 1 (to Sat 7 Nov): initial
    // training Monday to Friday, which is `fixedRoster[3]` as the BASE roster — TRAINING WITH NO
    // TIMES (owner, 8 Nov 2026: "Monday to Friday training with the other flavour"). Phase 2 (from
    // Sun 8 Nov): the DISPATCHER link on the vacant line between A. Targanov and B. Toth, which was
    // S. Warman's. `currentWeek: 3` there is REFERENCE-ANCHORED (A. Targanov's 2, plus one), not the
    // line she is on that week.
    // The owner gave the start as "Monday 4th of October"; 4 Oct 2026 is a Sunday, so the Monday,
    // 5 Oct, is used. Were it the 4th, only that Sunday would read differently (a rest day rather
    // than before her start), and the figure below would be the same.
    // ⚠️ `proRatedAL` is PROVISIONAL — a day-count of the Dispatcher base, entered on the
    // owner's word ("pro-rata her leave until I get it from the workbook", 8 Nov 2026). REPLACE it
    // with the workbook's `AL allowance` before the year ends, reading docs/AL_WORKBOOK.md §5 first:
    // for a joiner that column can hold the full grade figure. The January carry-back already caps a
    // day moved back by 2026's remaining days. Booked as a dated row in docs/MAINTENANCE_CALENDAR.md,
    // because a comment reminds nobody. It replaces only the Dispatcher BASE: days in lieu the clerks
    // credit (`lieuDays`) are added on top by getALEntitlement (al-contract.js). The copy of
    // 27 Nov 2026 still has no row for her, so it stays provisional.
    { name: 'J. Bangi',                currentWeek: 3,  rosterType: 'fixed',      role: 'Dispatcher',
      startDate: new Date(2026, 9, 5), proRatedAL: { 2026: 5 },
      rosterChanges: [{ from: new Date(2026, 10, 8), rosterType: 'dispatcher', currentWeek: 3 }] },

    // A. Guinea — started Mon 5 Oct 2026, the J. Bangi pattern. Phase 1 (to Sat 14 Nov): initial
    // training Monday to Friday, which is `fixedRoster[3]` as the BASE roster — TRAINING WITH NO TIMES
    // (owner, 12 Nov 2026: "other training flavour Monday to Friday with no set times until Saturday
    // 14th November"). Phase 2 (from Sun 15 Nov): the DISPATCHER link on A. Atkins's line, which he
    // leaves that day. `currentWeek: 9` there is REFERENCE-ANCHORED — A. Atkins's own base value, the
    // line at the 1 Feb 2026 reference Sunday — not the line he is on that week.
    // `proRatedAL` is TRANSCRIBED from the clerks' workbook (read 14 Nov 2026) — and NOT from its
    // `AL allowance` column, which the clerks leave at the full grade figure for a joiner; they carry
    // the reduction in the next column (AL_WORKBOOK.md §5). Re-read the book, never recompute. It
    // replaces only the Dispatcher BASE: days in lieu the clerks credit (`lieuDays`) are added on top.
    { name: 'A. Guinea',               currentWeek: 3,  rosterType: 'fixed',      role: 'Dispatcher',
      startDate: new Date(2026, 9, 5), proRatedAL: { 2026: 5 },
      rosterChanges: [{ from: new Date(2026, 10, 15), rosterType: 'dispatcher', currentWeek: 9 }] },

    // CES — Customer Experience Supervisors (reference: w/c 15 Feb 2026)
    { name: 'F. Mohamed',              currentWeek: 1,  rosterType: 'ces',        role: 'CES' },
    { name: 'P. Lloyd',                currentWeek: 2,  rosterType: 'ces',        role: 'CES' },
    { name: 'P. Prashanthan',          currentWeek: 3,  rosterType: 'ces',        role: 'CES' },
    // On the CES rotation from his 9 Jun 2026 start, on the line that was vacant until then — the
    // `currentWeek: 4` the vacant row carried, REFERENCE-ANCHORED (.claude/rules/roster-data.md). It
    // was 5 until 10 Nov 2026, chosen because 5 DISPLAYED week 4 on 1 Jul; but 5 is G. Rotaru's
    // anchor, so the two rows drew the same turns every week while the real vacancy stayed empty.
    // noProRate: pay and AL are full-year despite the mid-year startDate.
    { name: 'B. Khalil',               currentWeek: 4,  rosterType: 'ces',        role: 'CES', startDate: new Date(2026, 5, 9), noProRate: true, hidden: true }, // left Sep 2026; his line (currentWeek 4) is a CES vacancy, as Z. Lewis's week 7 is (below). Row kept so his past shifts and overrides still resolve
    { name: 'G. Rotaru',               currentWeek: 5,  rosterType: 'ces',        role: 'CES' },
    { name: 'L. Webster',              currentWeek: 6,  rosterType: 'ces',        role: 'CES' },
    { name: 'Z. Lewis',                currentWeek: 7,  rosterType: 'ces',        role: 'CES', hidden: true }, // left by 11 Nov 2026 (owner); the CES week-7 line is a vacancy. Row kept so their past shifts and overrides still resolve
    { name: 'M. Bowler',               currentWeek: 8,  rosterType: 'ces',        role: 'CES' },
    // K. Jedlinski — a CEA new starter (3 Jun 2026), a CES from Sun 22 Nov 2026 (owner, 13 Nov), on the CES
    // line W. Cummings leaves that day to become a manager. Three phases, each a dated move:
    //   · 3–27 Jun: an own fixed line, pattern 2 (09:00–16:00 Mon–Fri), the hours S. Boyle's placeholder line also has.
    //   · 28 Jun–21 Nov: the MAIN CEA link on wk10, the slot after O. Mylla that S. Boyle vacated. That line
    //     passes to M. Campbell on 22 Nov.
    //   · from 22 Nov: the CES link. `currentWeek: 9` there is REFERENCE-ANCHORED — W. Cummings's own base
    //     value, the line at the 15 Feb 2026 CES reference Sunday — not the week that line shows on 22 Nov.
    // The row sits here, among the CES, because every list draws a grade in this file's order.
    // ⚠️ `role` is the grade NOW. The pickers, Team Week and the roster import's name lists read it as of
    // the release, past weeks included, so 'CES' took effect for them the moment it went live. That is why
    // the release went out after the week of 15 Nov was uploaded and before the week of 22 Nov
    // (OPERATIONS_REFERENCE.md → "A member changes grade"). `roleHistory` dates the grade BEFORE it — CEA
    // up to and including Sat 21 Nov — for anything that must know the grade on a day, the Pay Calculator
    // among them, through `roleOn` (roster-roles.js).
    // `proRatedAL` is TRANSCRIBED from the clerk's workbook, not derived, and the joining year keeps it
    // through the promotion unless the workbook changes it; from the next year the allowance is the grade
    // held on 31 December (al-contract.js → `allowanceRole`). DO NOT recompute it from `startDate`: a
    // day-count formula, measured 6 Sep 2026, missed every mid-year starter's transcribed figure, some
    // in ways no formula from this file's fields can reach. See `.claude/skills/new-starter/SKILL.md`,
    // which is why the step now says ASK AND TRANSCRIBE.
    { name: 'K. Jedlinski',            currentWeek: 2,  rosterType: 'fixed',      role: 'CES',
      startDate: new Date(2026, 5, 3), proRatedAL: { 2026: 18 },
      roleHistory: [{ role: 'CEA', until: new Date(2026, 10, 21) }],
      rosterChanges: [{ from: new Date(2026, 5, 28), rosterType: 'main', currentWeek: 10 },
                      { from: new Date(2026, 10, 22), rosterType: 'ces', currentWeek: 9 }] },
    { name: 'S. Horsman',              currentWeek: 10, rosterType: 'ces',        role: 'CES' },

    // Management & clerks — login-only accounts; no roster of their own; hidden from the staff selector.
    // They can view and edit all staff data via admin.html but cannot access upload or auth setup features.
    { name: 'D. Watts',   currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'D. Harris',  currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'S. Gumbo',   currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'N. Bedingfield', currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true }, // started 15 Jun 2026; managerOnly has no roster, so no startDate/proRatedAL needed
    { name: 'H. Croft',   currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    { name: 'N. Sobers',  currentWeek: 1, rosterType: 'main', role: 'Management', hidden: true, managerOnly: true },
    // W. Cummings — a CES on line 9 until Sat 21 Nov 2026, a manager from Sun 22 Nov (owner, 13 Nov). K. Jedlinski
    // takes the CES line that day. Unlike the rows above, the base fields are REAL: `ces`, anchor 9, is the line
    // W. Cummings worked, so anything that still reads one of their past days reads it against the right shifts,
    // and roster-data.test.mjs checks K. Jedlinski's days from 22 Nov against this line. Nothing draws the row:
    // `managerOnly` takes it off every staff list, for every date, past ones included, because the lists read
    // `role`, the grade NOW — it left the CES lists when the release went out (OPERATIONS_REFERENCE.md → "A
    // member changes grade"). `roleHistory` keeps the CES grade, to Sat 21 Nov, for anything that asks the grade
    // on a day (`roleOn`, roster-roles.js). Manager access is `CONFIG.MANAGER_NAMES` (roster-data.js); it starts when Operations →
    // Set up accounts is next pressed, which the owner does on 22 Nov, and W. Cummings then signs out and back in.
    { name: 'W. Cummings', currentWeek: 9, rosterType: 'ces', role: 'Management', hidden: true, managerOnly: true,
      roleHistory: [{ role: 'CES', until: new Date(2026, 10, 21) }] },

    // Other Staff — login-only accounts with no roster and no manager or admin rights (owner, 23 Nov 2026): they
    // see what the retired staff PIN showed, under their own name. One row each, in this shape:
    //   { name: 'A. Surname', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true },
    { name: 'S. Fayombo',       currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true },
    { name: 'K. Matuseviciute', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true },
    // Then `npm run generate:roster-members`, and once the functions deploy has finished, Operations → Set up accounts.
];
