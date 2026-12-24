# The new CEA link — its page, and bringing it into the roster

*Not version-stamped; not a runtime asset.*

Needed once: when the new link starts (January 2027, the day not yet set). Its date is a row in `MAINTENANCE_CALENDAR.md`; retire this
file with the page.

---

## The new link page

`newlink.html` is the guide to the new CEA link — **Balanced V6**, chosen by the vote (DECISIONS.md → "The vote's result") — with the other two
shortlisted proposals folded away as the record. What changes from today is `newlink-guide.js`, about that design alone. The link **starts in
January 2027, not with the timetable** (owner, 2 Nov 2026; the day not yet set, owner, 8 Nov 2026). **Open**
since v25.60 to everyone on the normal CEA contract and the managers (owner, 9 Nov 2026), and to the names
in `CONFIG.NEWLINK_PREVIEW` (`roster-data.js`).

**Every setting is one line in `newlink-config.js`** — `CHOSEN`, `START_DAY` and `START_DAY_CONFIRMED` (`STARTS` follows them), `TIMETABLE_STARTS`, `CONTACT`,
`CONTACT_ROLE`, `PREFERENCE_TO`, `PREFERENCE_LAST_DAY`, `AUDIENCE` and `PACK_BASE` — each an owner decision recorded beside its line. The two
preference settings are who a preferred start week goes to and the last day for one: the Links Selector asks until then, and moving the day moves
the Calendar's notice too (its row in `calendar-notice-list.js`; `notice-words.test.mjs` holds them equal).

**`CHOSEN` names the design chosen** — 'Balanced V6', spelt as the page shows
it. Both pages read it through `chosenProposal`: the page is about that design and says when the link starts,
and the Links Selector shows it alone. A name off the shortlist throws, and `newlink-config.test.mjs` fails on
it first. The page's pre-vote state ("Have your say", a closing date, a phase switch) was retired on 18 Dec
2026; git history has it.

**Who is in charge is part of the wording.** The contact leads the change (`CONTACT_ROLE`, owner, 4 Nov
2026); the admin built the page and the tooling and decides neither, so **no line may name the admin as
deciding, recommending or collecting views**, and how the choice is made stays deliberately vague
(`newlink-config.test.mjs`, `e2e/newlink.spec.js`). The process is recorded in DECISIONS.md → The new CEA link,
not in anything colleagues read.

**Who it is for: everyone on the normal CEA contract, and the managers; a CEA bilingual contract keeps its
own links** (owner, 8 and 9 Nov 2026) — by contract, not line. CES and Dispatchers are not on it. **The
gate is the `newlinkAudience` role in `auth-policy.js`** (a `role: 'CEA'` member with no
`bilingualContract`, not `hidden`, or a name in `CONFIG.MANAGER_NAMES`), read by the `newlink` policy and,
through `canOpenNewlink`, the drawer's pill. It follows the roster: **a new starter on a normal CEA
contract gets the page once on the roster, and a leaver loses it when `hidden` is set.** It lives in
`auth-policy.js` because `newlink-boundary.test.mjs` keeps the page's modules out of every roster page;
`newlink-config.test.mjs` fails unless the role and `audienceNames()` agree. So **setting `AUDIENCE` to the
26 means changing the role in the same commit**, and closing the page is the policy line alone:
`'newlinkAudience'` out of the `newlink` policy.

**Letting somebody outside the audience in is one line**: their name, spelt as the roster spells it, in
`CONFIG.NEWLINK_PREVIEW` (`roster-data.js`), then bump and release. It is page access only — no claim, no
`npm run generate:copies`, no Set up accounts. `newlink-config.test.mjs` refuses a name not active
on the roster.

**Its PDFs are served by Firebase from `newlink-pack/`** (20 Dec 2026; the Pages mirror before), on the
project's SECOND address, `myb-roster.firebaseapp.com` (`PACK_BASE`): outside the scope of an app installed
from `myb-roster.web.app`, so "Open the PDF on its own" still gives a phone its own viewer, with Done. The
folder holds byte-for-byte copies of the eight originals under `docs/links-26/` (Firebase serves nothing
under `docs/`), and `newlink-config.test.mjs` fails while any copy differs — so **a changed pack PDF is
copied into `newlink-pack/` too** (`git add -f`: PDFs are git-ignored), then bumped and released. It also
fails on any other tracked PDF outside `docs/`, because Firebase now deploys PDFs.

## When the new link starts — bringing it into the roster

**Never edit `weeklyRoster` in place, and never change `MAIN_ROSTER_WEEKS` or
`MAIN_ROSTER_REFERENCE_DATE`.** A pattern has no start date — `getBaseShift` reads one table for every
date — so an in-place edit redraws every day already worked. Simulated on 10 November 2026 with a
shortlisted design, 5,433 of the 6,573 base shifts the main-link members had from 1 January to 9 November
2026 came out different, leave already taken was re-judged, and "Fill from calendar" for 2026 payslips
moved. Nothing errors; `roster-data.test.mjs` ("a pattern in force is never edited in place") fails
instead.

**Bring the link in as its own roster type, and move each colleague onto it with a dated
`rosterChanges` entry**, in one release:

1. **The table.** Add the chosen design's weeks to `roster-cycle-data.js` as a NEW export, copied cell for
   cell from `newlink-proposals.js`. Add it to `validateRosterPatterns`' default list (`roster-data.js`), or
   nothing checks it; every cell must pass (RD, OFF, SPARE, a real `HH:MM-HH:MM` whose ends differ, or a
   bare Other flavour Monday to Saturday). Classify it in `public-data-classification.test.mjs` (a shift
   pattern, public).
2. **Its length and reference Sunday** in `CONFIG` (`roster-data.js`): a `…_ROSTER_WEEKS` equal to the
   design's number of lines, and a `…_ROSTER_REFERENCE_DATE` at noon on a Sunday — the start Sunday is
   simplest — each classified in `public-data-classification.test.mjs`.
3. **The type, everywhere the five are named today:** `getWeekNumberForDate` (length and reference
   Sunday) and `getRosterForMember` (table, length, week prefix) in `roster-data.js`, and the member check
   in `calendar-member.js` (its "Unknown rosterType" list). **An unknown type falls through to `main`
   silently**, drawing today's link under the new name.
4. **The moves.** For each colleague on the owner's list (by CONTRACT, not line: a normal CEA contract on
   the bilingual link moves too; the `fixed` rows are the owner's call), ADD a `rosterChanges` entry
   `{ from: <start Sunday>, rosterType: '<new type>', currentWeek: <their line> }` after any existing ones.
   With the reference Sunday set to the start Sunday, `currentWeek` is simply their starting line (it is
   REFERENCE-ANCHORED: `.claude/rules/roster-data.md`). Leave each member's base fields and `weeklyRoster`
   untouched: they draw every date before the start.
5. **Leave `weeklyRoster` in place.** It draws every day before the start.
6. **Before releasing:** check every member's base shift on every date before the start Sunday is
   unchanged (snapshot and compare), that each mover's first week reads their line, and that the new type
   is in the `ROTATING` set of `roster-data.test.mjs`'s "no two rows hold one rotating line" test; then
   the suite must pass. No `npm run generate:copies`: the server copy carries no `rosterChanges`
   and no pattern.
7. **Booked leave, the same day the moves are released** (owner, 22 Dec 2026): the section below. A stored leave day is
   re-judged against the new line the moment the move ships: one now on a rest day costs nothing, and a working day now
   inside a holiday shows as a shift, with no leave on it. Have Resources' agreement to the extra days first.

## Booked leave on a new line

The card on Operations (`operations-line-move.js`). It is on the page only while somebody has a `rosterChanges` move ahead,
or one of the last four weeks: the app can compare the two lines only once the move is in the code, so the moves are
released first and the leave put right straight after, well before the start day.

1. Press **Check booked leave**. Nothing is read before that, and nothing is saved by it.
2. Open each person. **To add**: a rest day inside a holiday that is now a shift; untick one they mean to work. **To give
   back**: a booked day that is now rest. **To ask about**: leave over a swapped or changed shift; unticked, it stays leave.
   A day unticked is saved as **left as it is**, and not asked about again. **To mention**: a day the
   card never changes. Tell the person.
3. Press their button. It saves everything for that one person or nothing: a day changed since the check refuses it, by date.
   **Undo** puts their leave back, and leaves alone a day somebody has changed since.
4. **Copy the list** for the clerks. Until their workbook is changed, the Annual Leave sheet card reads a day given back as
   leave on a rest day and asks whether it was swapped: answer no. A day **added** reads as leave their sheet lacks, and its
   confirm would take that leave off again: have them write it in first, or don’t confirm that person.

## Who can open the Links Selector

The Links Selector (`links-selector.html`) is **open** to the New CEA Link page's audience since v27.28 (owner, 28 Nov
2026): the page and its 🗓️ drawer pill admit exactly whom New CEA Link admits, through `PAGE_POLICIES.selector.role`
in `auth-policy.js`. There is no switch (the one in `CONFIG` was retired on 19 Dec 2026): narrowing it is a change to
that role, with the "who it admits" tests in `nav-gates.test.mjs` and `e2e/links-selector.spec.js`. Whoever the page
refuses is told why by who they are (`refusalWords`). Nothing server-side moves either way: the page reads no Firestore of its own. When the new link's start day is agreed: `MAINTENANCE_CALENDAR.md`'s start-day row. When the link is brought into the roster (above), the page keeps drawing the
new link from `newlink-proposals.js`, and With mine leaves the coming move out until the start day (`rosterDayOn`). Once
the link has started, everyone's Calendar shows it, so retire the page then.
