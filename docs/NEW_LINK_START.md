# The new CEA link — its page, and bringing it into the roster

*Not version-stamped; not a runtime asset.*

Needed once: when the new link starts (January 2027, the day not yet agreed; the code holds Sunday 17 January as a stand-in). Its
date is a row in `MAINTENANCE_CALENDAR.md`; retire this file with the page.

---

## The new link page

`newlink.html` is the guide to the new CEA link — **Balanced V6**, chosen by the vote (DECISIONS.md → "The vote's result")
— with the other two shortlisted proposals folded away as the record. What changes from today is `newlink-guide.js`. The
link **starts in January 2027, not with the timetable** (owner, 2 Nov 2026; the day not yet set, owner, 8 Nov 2026).

**Every setting is one line in `newlink-config.js`** — `CHOSEN`, `START_DAY` and `START_DAY_CONFIRMED` (`STARTS` follows
them), `TIMETABLE_STARTS`, `CONTACT`, `CONTACT_ROLE`, `PREFERENCE_TO`, `PREFERENCE_LAST_DAY` and `PACK_BASE` —
each an owner decision recorded beside its line. The two preference settings are who a preferred start week goes to and
the last day for one: moving the day moves the Calendar's notice too (its row in `calendar-notice-list.js`;
`notice-words.test.mjs` holds them equal). **`CHOSEN`** is spelt as the page shows it and read by both pages through
`chosenProposal`; `newlink-config.test.mjs` fails on a name off the shortlist.

**Who is in charge is part of the wording.** The contact leads the change (`CONTACT_ROLE`, owner, 4 Nov 2026); the admin
built the page and the tooling and decides neither, so **no line may name the admin as deciding, recommending or
collecting views**, and how the choice is made stays deliberately vague (`newlink-config.test.mjs`,
`e2e/newlink.spec.js`). The process is recorded in DECISIONS.md → The new CEA link, not in anything colleagues read.

**Who it is for: everyone on the normal CEA contract, and the managers; a CEA bilingual contract keeps its own links**
(owner, 8 and 9 Nov 2026) — by contract, not line. CES and Dispatchers are not on it. **The gate is the `newlinkAudience`
role in `auth-policy.js`**, read by the `newlink` policy and the drawer's pill. It follows the roster: a new starter gets
the page once on it, and a leaver loses it when `hidden` is set. Closing the page is the policy line alone:
`'newlinkAudience'` out of the `newlink` policy.

**Letting somebody outside the audience in is one line**: their name, spelt as the roster spells it, in
`CONFIG.NEWLINK_PREVIEW` (`roster-data.js`), then bump and release. It is page access only.

**Its PDFs are served by Firebase from `newlink-pack/`**, on the project's SECOND address, `myb-roster.firebaseapp.com`
(`PACK_BASE`): outside the scope of an app installed from `myb-roster.web.app`, so "Open the PDF on its own" gives a phone
its own viewer, with Done. The folder holds byte-for-byte copies of the eight originals under `docs/links-26/` (Firebase
serves nothing under `docs/`), and `newlink-config.test.mjs` fails while any copy differs — so **a changed pack PDF is
copied into `newlink-pack/` too** (`git add -f`: PDFs are git-ignored), then bumped and released. It also fails on any
other tracked PDF outside `docs/`, because Firebase deploys PDFs.

**The film leads the page** (`FILM`, `newlink-config.js`): `Balanced-V6-film.mp4` and its captions, in `newlink-pack/` and in the
Linksdesigner repository's `links/cea-26/film/`, so a new cut goes to both. It says only "January 2027" for the start, and its voice
needs the credit in `newlink-pack/CREDITS.md`, which the page's `?` panel also gives. The page hides it if another design is chosen.

## When the new link starts — bringing it into the roster

**Never edit `weeklyRoster` in place, and never change `MAIN_ROSTER_WEEKS` or `MAIN_ROSTER_REFERENCE_DATE`.** A pattern has
no start date — `getBaseShift` reads one table for every date — so an in-place edit redraws every day already worked,
re-judges leave already taken and moves "Fill from calendar" on past payslips. Nothing errors; `roster-data.test.mjs` ("a
pattern in force is never edited in place") fails instead.

**The link is its own roster type, `cea2027`, and it is in the app with nobody on it.** The table is `cea2027Roster`
(`roster-cycle-data.js`), its length and first Sunday are `CEA2027_ROSTER_WEEKS` and `CEA2027_ROSTER_REFERENCE_DATE` in `CONFIG`,
and its row is in `ROSTER_TYPES` (`roster-data.js`). It draws nothing until somebody is moved onto it.
`newlink-config.test.mjs` holds the table to the chosen design cell for cell and its first Sunday to `START_DAY`, and walks a
colleague onto each of the 26 lines: no day before the move changes, and every day after it is the one the Links Selector showed.

**What is left is one release, once the owner has the start day and everyone's lines:**

1. **The day.** Set `START_DAY` and `START_DAY_CONFIRMED` (`newlink-config.js`), `CEA2027_ROSTER_REFERENCE_DATE` (`roster-data.js`,
   noon on that same Sunday) and `LINK_STARTS` (`docs/links-26/tooling/link.mjs`). `roster-data.test.mjs` pins that Sunday by hand
   and names each place to change.
2. **The moves.** For each colleague on the owner's list (by CONTRACT, not line: a normal CEA contract on the bilingual link
   moves too; the CEA on a fixed pattern holds one of the 26 lines but keeps the fixed hours, Monday to Friday for now
   (owner, 24 Dec 2026), so their row needs no entry unless that changes: ask again before the start), ADD a `rosterChanges` entry
   `{ from: <start Sunday>, rosterType: 'cea2027', currentWeek: <their line> }` after any existing ones. `currentWeek` is simply
   their starting line, because the reference Sunday is the start Sunday (it is REFERENCE-ANCHORED:
   `.claude/rules/roster-data.md`). **Spell the type exactly: an unknown one draws today's link, silently.** Two colleagues on
   one line fail `roster-data.test.mjs`.
3. **Leave `weeklyRoster` and each member's base fields untouched.** They draw every day before the start.
4. **Before releasing:** take every member's base shift on every date before the start Sunday, with and without the moves, and
   compare: nothing may differ. Read each mover's first week against their line. Then the suite must pass, and again with the
   clock past the start (`scripts/shift-clock.mjs`). No `npm run generate:copies`: the server copy carries no `rosterChanges` and
   no pattern.
5. **Booked leave, the same day the moves are released** (owner, 22 Dec 2026): the section below. The moment the move ships,
   a stored leave day now on a rest day costs nothing, and a working day now inside a holiday shows as a shift. Have
   Resources' agreement to the extra days first.

**Rehearsed on 26 Dec 2026** on a private copy, every normal-contract CEA on an invented line. The app needed no change. Tests that
had borrowed a colleague who had never moved now use an invented one (`inventedAtWorkOn`, `test-fixtures/invented-members.mjs`),
and the quick tests passed on 17 January, 15 February, 7 April and 27 December 2027 as well.

## Booked leave on a new line

The card on Operations (`operations-line-move.js`). It is on the page only while somebody has a `rosterChanges` move ahead,
or one in the last four weeks. The app can compare the two lines only once the move is in the code, so the moves are
released first and the leave put right straight after.

1. Press **Check booked leave**. Nothing is read before that, and nothing is saved by it.
2. Open each person. **To add**: a rest day inside a holiday that is now a shift; untick one they mean to work. **To give
   back**: a booked day that is now rest. **To ask about**: leave over a swapped or changed shift; unticked, it stays leave.
   A day unticked is saved as **left as it is**, and not asked about again. **To mention**: a day the card never changes.
   Tell the person.
3. Press their button. It saves everything for that one person or nothing: a day changed since the check refuses it, by date.
   **Undo** puts their leave back, and leaves alone a day somebody has changed since.
4. **Copy the list** for the clerks. Until their workbook is changed, the Annual Leave sheet card reads a day given back as
   leave on a rest day and asks whether it was swapped: answer no. A day **added** reads as leave their sheet lacks, and its
   confirm would take that leave off again: have them write it in first, or don’t confirm that person.

## Who can open the Links Selector

`links-selector.html` admits exactly whom New CEA Link admits (owner, 28 Nov 2026), through `PAGE_POLICIES.selector.role` in
`auth-policy.js`. Narrowing it is a change to that role, with the "who it admits" tests in `nav-gates.test.mjs` and
`e2e/links-selector.spec.js`. When the start day is agreed: `MAINTENANCE_CALENDAR.md`'s start-day row. Once the link is in
the roster the page still draws it from `newlink-proposals.js`, and With mine leaves the coming move out until the start day
(`rosterDayOn`). Once the link has started, everyone's Calendar shows it, so retire the page then.
