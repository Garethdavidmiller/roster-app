# AL_WORKBOOK.md — the depot annual-leave workbook

*Not version-stamped; not a runtime asset.* **Reached by `/al-workbook`**, which holds no knowledge of its own: it exists
so that §0 is read BEFORE an answer is given.

> ## ⚠️ THIS IS A WORK IN PROGRESS, NOT A SPECIFICATION
>
> It is what each upload has taught so far, only partly confirmed by the owner (each claim's marker says which). Treat it as
> a starting point to be checked against the file in front of you, never as a fact to quote back. **It gets better only if
> the session improves it:**
>
> - **Ask.** When something does not add up, or an assumption is load-bearing and unconfirmed, put the question to the owner
>   rather than picking the likelier reading.
> - **Point things out.** A duplicate row, a person in one system and not the other, a figure that changed since last time —
>   say so, even when it was not asked.
> - **Write it back HERE, in the same session.** Update the section, strike the open question, move the marker. An answer
>   that stays in the chat is lost.
> - **Record what changed** in §12.

**Evidence markers, used on every claim:** **[measured]** = read out of a file. **[inferred]** = the best reading of measured
facts, NOT confirmed by the owner. **[unknown]** = neither, and stated as unknown rather than guessed. **[owner]** = the
owner's word. Row numbers are the 2026 file's unless a date says otherwise, and **rows move between copies**.

**This file names nobody** (§12). Every example is "a member" or a workbook ROW number, and must stay that way: `docs/` is
served publicly by the GitHub Pages mirror.

---

## 0 · THE RULE THAT MUST NOT BE GOT WRONG

**When asked for a person's annual leave, the over-quota days are part of the answer.**

A day recorded in the `AL over depot quota` column is real annual leave. The person is off work, it is deducted from their
entitlement, and it is **invisible in the calendar grid** — so any answer built only from the grid is short by exactly those
days and reads as complete. It has happened twice.

So, before answering any question about somebody's leave:

1. **Read their column E first**, not last, and read its threaded comment for the dates (§5, §6).
2. **List the over-quota days alongside the grid days**, in date order, marked as over-quota — never as a footnote, and never
   merely as a total.
3. If column E has a value whose comment cannot be read, or does not name dates, **say so in the answer**. An unexplained
   deduction is a question for the owner, not a rounding error.
4. **Give the days the person is actually away**, marking which ones cost entitlement — Sundays and Closed days sit inside
   blocks and cost nothing, but leaving them out hands the reader a gap that does not exist in their life (§4).

---

## 1 · What the workbook actually is

It is **the depot's leave-quota grid**, not a leave register. Chiltern limits how many people may be off on any one day at
any one location, and the workbook allocates those slots. How much leave somebody has taken is a *by-product* of that, which
is the source of every discrepancy in §9.

It covers the whole Chiltern estate. **Only the Marylebone sheets are ours.** It is maintained by the roster clerks, not by
the app: two of them sign the comments, and one is not on the app roster. [measured]

**Hash the file before reading it** [measured]: an upload can be byte-for-byte one already read. `docProps/core.xml` →
`dcterms:modified` gives the clerks' last save, the date every figure in it is AS OF. Say both in the answer: leave booked
after that save can be in the app and not in the sheet, and is not a discrepancy. **Keep the previous upload, or its leave
file, until the next one is read**, or nothing can be compared and every carried answer comes back as a question.

---

## 2 · Which sheets to read — and the decoy

| Sheet | Use it? | What it is [measured] |
|---|---|---|
| **`New Marylebone Calendar`** | ✅ **yes** | The live quota grid, one row per date. The 2026 file's runs 1 Jan 2026 → 2 Jan 2027. |
| **`New Marylebone Totals`** | ✅ **yes** | One row per person: allowance, used, remaining. |
| `Marylebone Calendar` | ❌ **no** | **A 2021 sheet**, dates from 1 Jan 2021, holding people who have long left. The easiest mistake to make here, because the name looks more canonical than the one you want. |
| `Marylebone Totals` | ❌ no | The 2021 counterpart (§8 defect 8). Its over-quota column is headed **"AL over allocation"**. |
| `Marylebone Block` | ⚠️ barely examined | A per-person Week 1–4 grid, same four-state legend; purpose [unknown]. It names each person's LINE beside them, and carries the same duplicate rows as the totals sheet. |
| Every other location's sheets | ❌ no | Other depots. |

**Each year is a NEW FILE with the same sheet names** [measured]. The 2027 file's `New Marylebone Calendar` runs 1 Jan to
31 Dec 2027, and the 2021 sheets are still in it, hidden. It was made by COPYING the year before, so some figures in it can
be last year's: §8 defect 14.

---

## 3 · How one person's figure is built

Each row of `New Marylebone Totals` is:

| Col | Header | Source |
|---|---|---|
| A | Role | typed — `CEA` · `BLCEA` · `CES` · `DISP`. **`BLCEA` is the LINE, not the CONTRACT** [measured]: a plain CEA is routinely placed on a bilingual line, so a `BLCEA` row can rightly carry 32. The 32/34 split across all seven `BLCEA` rows matches the app's `bilingualContract` exactly, so ask that field, never this column. It can disagree with the app on the line too (§10 question 12). |
| B | Name | typed — `Surname . I` (see §7) |
| C | c/f previous year | typed |
| D | AL allowance | typed — **not always the joining-year figure**: a recent joiner's row can keep the full grade figure here and pro-rate in column E (§5) |
| E | **AL over depot quota** | **typed** — see §5 |
| F | Total | `=C+D` |
| G | Used | `=COUNTIF('New Marylebone Calendar'!<range>,"<name>")` |
| H | Remaining | `=F-(G+E)` |

**Remaining is *not* allowance minus used.** Column E is deducted as well:

```
Remaining = (c/f + allowance) − (days found in the grid + days recorded over quota)
```

**The COUNTIF range differs by grade**, because each grade has its own block of slot columns [measured]:

| Grade block | Calendar columns | Slots per day |
|---|---|---|
| CEA and Bilingual CEA | **C–F** | 4 |
| CES | **G–H** | 2 |
| Dispatchers | **I–J** | 2 |

Never count a name across the whole sheet — a CES name inside the CEA block would be somebody else's row, and the reverse
would double-count.

---

## 4 · The grid, and the four cell states

Every cell in a grade block is one slot on one date, holding a name or one of four states: `Available` · `Pending` · `N/A` ·
`Closed`. [measured] Two matter when counting:

- **`Closed`** — the slot does not exist that day. Christmas Day and Boxing Day are Closed across every block.
- **`N/A`** — not bookable. **Sundays are the big one:** Sunday rows carry no slots, and where a person's leave block spans a
  Sunday the clerk writes their name in as free text — `N/A <I> <Surname>` — so the block reads continuously.

**Those free-text Sunday tags are never counted, and must never be counted.** `COUNTIF` looks for the exact `Surname . I`
form, so they do not match. The app agrees: Sundays are uncontracted, and it refuses an AL override on one
(`SUNDAY_FORBIDDEN_TYPES` in `override-utils.js`).

**But a PLAIN name in a Sunday cell IS counted** [measured, one in the 6 Nov file], and the sheet then deducts a Sunday the
app can never hold. Sweep Sundays for plain names before trusting a row's Used figure.

**And tagged Sundays still belong in an answer** (§0 step 4): give the days the person is *away*, marking which are deducted.

> ## ⚠️ ADD THE TABLE UP BEFORE YOU SEND IT — blocks LOSE the isolated day
>
> Grouping days into blocks of absence is right, but **a single day with nothing either side of it has no block to join, and
> drops out** — and the answer then looks TIDIER. The check, every time, before sending:
>
> **Count the DISTINCT dates in the answer. The set must equal the grid days plus column E — not just the total, the SET.**
> A table that drops one date and lists another twice has the right total over two errors. The reader cannot perform this
> check: the grid total is not in front of them.

**A Sunday tag does not always sit INSIDE a block, and the day is not always a rest day** [measured]. A tag can open an
absence, or stand completely alone in a week of solid shifts, on a Sunday the member's pattern has them WORKING. So **check
the base roster every time.** Where the person was due at work, say they were away from a shift and that it cost no
entitlement — do not drop it because the app has no way to hold it.

- **ASK "was the member DUE AT WORK", not "was a shift named".** SPARE is contracted. Of the 75 tags in the CEA block (14 Sep
  2026) the pattern had a named shift on 31, a Spare on 21 and a rest day on 23: **69% contracted**. Across all three grades
  on the 6 Nov file (173 tags, 171 read), 83, 32 and 56: two in three.
- **The census is against the PATTERN, not what was PUBLISHED** [owner: three tagged Sundays thought missing were "already on
  the roster"]. `getBaseShift` returns the rotating pattern; the published week can change any day, and the import writes
  that as an override. So the "named shift" count is an UPPER BOUND, and **a tagged Sunday is NOT automatically a hole in the
  app**: check whether the published roster already covers it. Settling it needs the overrides (`resolveEffectiveShift` with
  the override map loaded, from Firestore); until then report the tag and the pattern, and say which it is.
- **It is a reconciliation trap pointing the opposite way from over-quota**: a day the APP cannot show. The app displays a
  rostered Sunday shift with nothing recorded against it while the workbook says the person was off. Neither is wrong.
- **Tagging is at the clerk's discretion and is not consistent.** An absent tag is silence, not evidence the person worked —
  §0 step 3 applies.
- A running tally of whoever happened to be asked about is not a census: a population question needs the whole count.

---

## 5 · "AL over depot quota" — the column that is not in the grid

*These days go in the answer. §0 is the rule; this is the mechanism.*

**What it is [inferred, strongly]:** annual leave that was **granted on a day the quota was already full**, so there was no
slot to write the name in. It is deducted from Remaining without ever appearing in the calendar, and **nothing in the grid
marks it**. Every dated over-quota day checked — 33 dates across 22 rows, every grade — falls on a day its grade had no
**AVAILABLE** slot. A slot marked `Closed` or `N/A` does not exist that day, so a two-slot block holding one name and one
`Closed` is full; a check that demands a name in every slot reports false exceptions. [measured]

**Worked example.** A member's comment reads `24/12`, and on Thu 24 Dec 2026 all four CEA slots already hold a name. They are
booked 22, 23, 28 and 29 Dec: Christmas Eve sits in the middle of one absence, granted as a fifth person. Their year is **the
grid days + 24 Dec**.

**Where the dates live.** Each column-E value carries a **threaded comment naming the date(s)**; the exceptions are §8 defects
5, 7 and 11, and the day counted twice, below. [measured] `openpyxl` (3.1.5) DOES show them: `cell.comment.text` is Excel's
legacy placeholder *and then the body*, as `…Learn more: <url>\n\nComment:\n    24/12`, with replies as `Reply:\n    …`. §6's
XML route is the cross-check.

**Reading a comment** [measured]:

- **Read the replies, not just the body.** One cell worth 3 names one date in the body and two in replies.
- **Both `24/12` and `19.08` are dates**, `DD/MM` order — but the full stop only between two-digit parts (`19.08`,
  `21.10.2026`): `1.5 DAYS` is not the first of May.
- **It can be a lump with no dates** (`A/L FROM PRE JUNE 2026`), a balance carried in from elsewhere. Read the comment before
  assuming the value means over-quota days.
- **It can name a date the GRID also holds** — granted over quota, then given a slot when one freed. Usually **E is right**:
  it counts the dated days NOT in the grid. Count such a day once, from the grid, and check a comment's dates against the
  grid before reporting a mismatch.
- **…and E can count that day TOO**: an E of 3 over three dates, one of them in the grid. The sheet's Remaining is then one
  day LOW, the app is right, and the difference is not leave. The script marks the day `countedTwice` and gives it back.
- **A `DD/MM` in the first days of January can be EITHER January** — the grid runs into the next one (§2). A date BESIDE it
  settles it, or **when it was written**: every threaded comment carries `dT`, and a clerk records leave ahead of time, not a
  year ahead (§6). One `02/01`, written on 3 Oct 2025, is 2 January 2026 [owner].
- **A joiner's START DATE is a date in the same comment** (`STARTED ON 20/09`, `START DATE 19/10`). A mechanical scan must
  drop the first date after the word, **and nothing else**: an entry with another date beside it (`STARTED 05/10, A/L 24/12`)
  may name a day of leave, so the script stops on it.

> **COLUMN E ALSO PRO-RATES A JOINER — and then the allowance column overstates them** [measured]. Some joiners' rows (8, 68
> and 76) keep column D at the FULL grade figure (32 for a CEA, 22 for a Dispatcher) and carry the reduction in column E; the
> comment gives the start date (`STARTED 5/10`) and sometimes the allowance in words (`9 DAYS LEAVE ALLOWANCE`). Dated
> over-quota days can be REPLIES in the same thread, so E is the reduction plus those days (25 = 23 + 2):
>
> ```
> joining-year allowance = D − (E − dated over-quota days)      e.g. 32 − (25 − 2) = 9
> ```
>
> `Remaining` still comes out right. Another joiner's row (73) has the pro-rated figure typed straight into D — so **both
> conventions are live in the same sheet**, and neither is marked. Read the comment on every joiner's row before quoting an
> allowance, and before the §9 check against `proRatedAL`.
>
> **The start date can sit on the ALLOWANCE cell too** (D76). It is not leave, but it is the start date a `/new-starter`
> needs; `scripts/make-leave-file.mjs` reports any such comment for reading by hand.

> ## ✅ THE APP IS SHORT OF THE OVER-QUOTA DAY TOO, until it is recorded
>
> [measured against the app's own figure] One member read **7 remaining** in the app and **6** in the workbook: 32 − 25 grid
> days = 7, against 32 − (25 + 1 over quota) = 6. So:
>
> - **An over-quota day should be RECORDED in the app as annual leave** (a leave sheet Save or a hand entry), not just
>   mentioned in the answer. Until it is, that member's balance stays a day generous. Clear them in one pass, not one
>   question at a time.
> - **A one-day gap between the app and the sheet is column E until proved otherwise.** Check it first.
> - Where the pattern makes the day a REST day, recording it by hand warns (`al-swapped-days.js`) and the answer is **Use a
>   leave day**.

**A slot marked `N/A` can carry a comment NAMING somebody** [measured: all 40 `N/A` slots on the 2027 calendar do]. Most read
`<name> RD`: a rest day inside that person's block, nothing to count. Some name a person and nothing else, or say `AL`, on a
day the pattern has them AT WORK, and the sheet's Used does not count them (three people, nine days, all 1–9 January). **They
look like leave charged to the OLD year** [inferred]: two of the three have exactly as many undated column-E days in the 2026
file (3 and 4), and January 2026's `N/A` slots say `AL` the same way. §10 question 18. **The script asks about each**
(`slot-comment`, §6) and charges one in the sheet's OWN January to the year before; the card lets the admin choose again. A
comment can give another reason for being away: that is not leave, and the reason is never repeated.

---

## 6 · Reading it mechanically

**Let the script do the whole method.** `node scripts/make-leave-file.mjs` reads the workbook the way this section and §7
describe, and writes the **leave file** that Operations → Annual leave sheet checks against the app (`docs/DECISIONS.md` →
The annual leave uploader; the usage line and every rule are in the script's header). In short:

- It **asks** about anything it cannot settle mechanically — a name, a duplicate row, a January date, a comment date in a
  shape it does not read (`24 Dec`, `Christmas Eve`, a half day), dates beside a blank count that have words with them
  (`NOT TAKEN`), a carried name the roster now contradicts — and writes nothing until it has the answers.
- A name is matched only within its own grade block (§3), and a **one-word Sunday tag never by itself** (§7).
- It **refuses** a workbook that is not shaped the way this file describes, and a person's row whose Used is blank while the
  row still holds a name or a column-E figure or comment.
- Its own count must equal the sheet's cached Used on **every** row, bar a ruling below.
- It will not write its output inside the repository: **the output names colleagues against their leave** (§12). Keep it with
  the workbook: a name answered by hand (a first-name tag's) lives only in its `nameMap`, so losing it means asking again.

**An early-January date is settled by WHEN its comment was written.** Of its two readings, the one within the twelve months
after that entry's own `dT` (a reply by its own), or the 31 days before it, is the date. Written in early January, both fit,
so the time settles nothing. A date beside it still settles it too; where they disagree, or neither does, it asks.

**The owner's rulings on §8 defects 10 and 13 are ANSWERS, and the leave file carries them.** Each is a question of its own
kind, keyed by the grade block and the row's spelling (and a double slot's date), never by row:

| Question | Answers-file field and answer | What it does |
|---|---|---|
| `typed-used` | `typedUsed: { "<grade>\|<spelling>": "count-the-grid" }` | counts the row's days from the grid under its column-B spelling, in its own block, as if the COUNTIF were there |
| `double-slot` | `doubleSlots: { "<grade>\|<spelling>\|<YYYY-MM-DD>": "one-day" }` | one day of leave; the second slot read as Available |
| `slot-comment` | `slots: { "<grade>\|<YYYY-MM-DD>\|<comment, lower case>": "<app name>" }`, or `null` | leave no figure counts (§5); `null` is not leave |

Any other answer is asked again. Still refused: a typed Used with no grade or `Surname . I`, or no counted row of its grade;
three slots on one date. Leavers and managers are not asked. Each ruling applied is recorded on the person (`rulings`), and
the file's checks accept the printed Used differing from the days by exactly the ruling, on that row only; the corrected
Remaining gives it back, and the card says why. A later run with `--previous` applies a carried ruling without asking while
the situation is the same (same typed figure; same name, block and date); a changed figure is asked again, and a ruling whose
situation has gone is dropped with a note. A `--previous` file older than version 2 carries none: answer the re-asked two
from the rulings.

For any other ruled defect, edit a working copy's sheet XML inside the zip (**never re-save through `openpyxl`**: it drops
every cached value), and say which cells changed.

**By hand:**

```python
import openpyxl
wb  = openpyxl.load_workbook(path, data_only=True)   # values
wbf = openpyxl.load_workbook(path)                   # formulas — needed for the COUNTIF ranges
```

**On `New Marylebone Calendar`, column A is the WEEKDAY NAME and column B is the DATE**; row 1 is the block headers and the
dates start on row 2 (1 January). A fresh container may not have `openpyxl` — `pip install openpyxl`; it is not a project
dependency and should not become one. Threaded comments, from the XML:

```python
import glob, zipfile, xml.etree.ElementTree as ET
# unzip 'xl/threadedComments/*' and 'xl/persons/*' out of the .xlsx first
persons = {p.get('id'): p.get('displayName')
           for f in glob.glob('xl/persons/*.xml') for p in ET.parse(f).getroot()}
for fn in glob.glob('xl/threadedComments/*.xml'):
    for c in ET.parse(fn).getroot():
        print(c.get('ref'), persons.get(c.get('personId')), ''.join(c.itertext()).strip())
```

> **SCOPE THEM TO THE SHEET, OR THE WORKBOOK WILL INVENT LEAVE.** [measured] There is one comment file per sheet, **not** named
> after the sheet. Read into one dict keyed by cell ref, all 23 sheets merge, and the calendar sheets carry hundreds of
> comments in the same columns: `E22` came back with a February date nobody took. Map through the relationships:
> `xl/workbook.xml` + `xl/_rels/workbook.xml.rels` give sheet NAME → `sheetN.xml`, and `xl/worksheets/_rels/sheetN.xml.rels`
> names that sheet's `threadedCommentM.xml`. Never hardcode the numbers: they are a property of the file.

**To put the app's pattern beside a date, ask the app**: a Node script run from the repository root can import `getBaseShift`
and `isBankHoliday` from `roster-data.js`, with scheduled roster moves applied. Marking a sheet day the app will not count (a
Sunday, or a rest day on the pattern) this way agreed exactly with `alPosition`'s own uncounted days (16 of 16).

---

## 7 · Names — the workbook's form vs the app's

The workbook writes **`Surname . I`**; the app writes **`I. Surname`**. Match on (initial, surname), case-insensitively — and
know the exceptions, because a naive match silently drops people.

**Surnames the workbook changes** [measured]: a **double-barrelled surname shortened** to the first part's initial
(`X-Surname . I` for `I. Xxxx-Surname`; two rows); a **surname spelled differently** from the app's (a letter dropped); a
**surname spelled two ways within the same sheet** (grid cells one way, a Sunday tag the other).

**Initials that disagree** — four rows with the app's surname and a different initial (9/18, 50, and the Dispatcher at row 71
of the 27 Nov file), all **confirmed by the owner as the same person**: the workbook uses the name the member goes by, the app
the legal first name. Treat an initial-only mismatch as the same person to CONFIRM with the owner, never as two people and
never as a match made silently. The owner's explanation is personal, so it is not written here.

**Management accounts are absent from the workbook, correctly**: they hold no roster line.

> ## ⚠️ THE SUNDAY TAGS ARE NOT A NAME SOURCE
>
> They are typed by hand: first names only, nicknames, misspellings. Use them to *locate* a Sunday inside a block, never to
> identify a person. [measured]
>
> - **EIGHT TAGS CARRY A FIRST NAME AND NOTHING ELSE** (three names; the same eight in the 6 Nov file). A surname scan misses
>   them entirely, and the answer is short. **Run the method; do not ask the owner first who they are.**
> - **The slot column is EVIDENCE, not proof.** A leave block holds ONE slot letter for its whole run, so the Sunday cell in
>   that column probably belongs to whoever holds the days either side. Tested on every readable tag: the same person on BOTH
>   sides is right **20 times in 21**; on **one side only**, 51 in 83 — little better than a guess, and it misled on a real
>   tag the owner then named otherwise. **Never file a tag under somebody on the slot column alone.** The script places a tag
>   by its text or by an answer, and offers the slot column in its question.
> - **A REVERSED TAG READS AS A BOOKING**: `<I> <Surname> N/A`, name before state (two members). A scan testing
>   `startswith("N/A")` files it as a booked day, on a Sunday. **Test for the state ANYWHERE in the cell** — and cross-check
>   against the row's `COUNTIF`, which is immune. One tag repeats the state: `N/A <I> <Surname> NA`.
> - **A cell can hold whitespace that is neither empty nor a value** (twenty spaces). Strip before testing.
>
> **⚠️ A SHORT SURNAME SUBSTRING-MATCHES PLACE NAMES**: one four-letter surname "hit" the South Bucks sheets, inside
> "Beaconsfield & Seer Green". The workbook holds every Chiltern location: **confirm any cross-sheet hit by reading the actual
> cell.**

---

## 8 · Known defects in the workbook itself

Every one of these is silent, and every one has been seen. [measured] **Re-sweep every new copy: which rows are affected
changes between files.**

> **NEVER KEY ANYTHING BY MEMBER NAME IN THIS WORKBOOK.** Three names are duplicated (defect 1), so a name-keyed dict, set or
> lookup drops rows silently and the total still looks plausible. Key by ROW.

1. **Duplicate person rows — THREE pairs.** The two rows can report a different Remaining for the same person, and nothing
   says the other exists. **Always check whether a name appears more than once before quoting a figure.**

   | Rows | The two rows say |
   |---|---|
   | 6, 56 | **CEA** c/f 2, allow 32, E 2, used **0**, rem 32 ·· **CES** allow 34, E 3, used **24**, rem 7. The CEA row reads as abandoned and re-created under the right grade (its over-quota dates are the first half of the CES row's), but it holds the sheet's only live c/f (defect 6) |
   | 9, 18 | identical (0 used, 32 rem) |
   | 10, 19 | the same 28 grid days, but row 10 has E 1 (`24/02`) / rem 3 and row 19 a blank E / rem 4. **Row 10 is the correct one** |

   Rows 9–10 and 18–19 hold the same two people in the same order, and `Marylebone Block` repeats the duplication (rows 10 and
   19). So a duplicate means a BLOCK was copied: check the rows either side, not only the name you were asked about.
2. **Rows that read MINUS ONE.** `F-(G+E)` is not clamped (nor is the app's `alPosition`, deliberately), so the grid and
   column E hold a day more than the allowance. Five in the 27 Nov file: rows 10, 12, 22, 24 and 27 — two at 33 used against
   32, three through one column-E day. The cause is not established; §10 question 10 governs how any of them is described.
3. **A person in the workbook who is not on the app roster**, with five real CES grid days in June: a leaver [owner]. Their
   row is row 48, relabelled `Vacancy` (defect 12).
4. **An off-by-one COUNTIF range.** Two rows count `G2:H367` where their neighbours count `G2:H368`. Harmless in 2026 (the
   excluded row is `Closed`), but wrong once the sheet is extended (defect 16).
5. **The over-quota column is hand-typed**, and cannot be derived or checked from anything else in the file. If the comment is
   missing, the date is gone: the answer can be complete on the total and not on the days, and only the clerks can recover
   them. Row 51 (CES, E = 2) is so in the September to November copies; others come and go (row 57 on 6 Nov, row 31 with E = 3 on 27 Nov). E
   can also rise between copies with no dated days behind it. Ask the clerks, never place them. On the 3 Dec copy five of six
   rows with undated column-E days stand at exactly 0 remaining; why is a question for the clerks.
6. **Carry-forward is used on EXACTLY ONE live row**: row 6, c/f = 2. Twelve more, up to 13 days, sit on the **2021** sheet
   (defect 8). The app holds a carried day per DAY, not as a figure (§9).
7. **An over-quota comment with no value beside it.** Row 17 carries `10/04` on E17, but **E17 itself is empty**; Excel reads
   the blank as zero and nothing errors. **Read the comment even when the cell is blank.** Fri 10 Apr 2026 IS a real
   over-quota day (a working day in the middle of a week's absence, all four slots full), so **E17 should read 1** and the
   position is 33 days against 32. Three systems give three answers:

   | Source | Says | Why |
   |---|---|---|
   | the workbook's formula | **0** | E17 blank |
   | the comment | **−1** | 33 days used against 32 |
   | the app | **2** | it counts 30, refusing two rest-day bookings (§10, question 11) |

   That row's surname has two spellings in the workbook; all its grid cells use column B's, so the count is not dropping
   days. Re-check if anybody edits the grid.
8. **THERE ARE TWO MARYLEBONE REGISTERS IN THIS FILE, AND THE STALE ONE IS FROM 2021** (§2). A name search returns **two
   totals rows for one person**, and nothing on the row says which year it is: one member reads 23 used and 9 remaining on
   the live sheet, **0 and 32** on the 2021 one. The stale row is entirely plausible, with the same `Surname . I` and the same
   allowance (20 of 51 names are on both). **Always name the sheet**; every figure here is from the `New Marylebone` two.
9. **A name spelt two ways IN THE GRID, so the row's own count misses days.** One Dispatcher's surname appears 22 times one
   way and 9 times (one block) another; the `COUNTIF` matches the first only. Before trusting any Used figure, count the
   grade block for the surname LOOSELY and compare. **Count them** [owner, 14 Nov 2026]: a misspelt name in the grid is still that person's
   leave, so an answer counts them and gives the figure the sheet shows beside it.
10. **A person with grid bookings and no totals row.** One Dispatcher has 22 days in the block and **no row at all**, so
   nothing counts them and no Remaining exists. The app has the member. The leave script imports them as `no-totals-row`;
   with nowhere for their over-quota leave either, a Save never removes such a person's app-only leave (`no-totals`,
   `al-leave-compare.js`).

   **A DIFFERENT Dispatcher row has its Used TYPED, not counted** (row 71 of the 27 Nov file): column G holds the number 24,
   so Remaining reads 0 whatever the grid holds; the grid has 21 days, which leaves 3. Only the FORMULA view shows it.
   **Owner's ruling [3 Dec 2026]: count it from the grid** (`typed-used`, §6). These are two people: match a row to a defect by its
   criterion and days.
11. **A column-E value its comment does not account for.** One Dispatcher row (67) has E = 5 and a comment naming a single
   date. §0 step 3 applies: a question for the clerks.
12. **A leaver's totals row is relabelled `Vacancy`, and still counts them.** Row 16's column B reads `Vacancy`, but its
   COUNTIF still names a CEA leaver (`hidden` in the app) with three February days; row 48 is the same (defect 3). **Read the
   COUNTIF's criterion, never column B: the criterion is what the row counts.** A third, row 25 (CEA), has its criterion
   overtyped and counts nothing; its allowance (24) belongs to nobody, and the script leaves it out with a note.
13. **One person in two slots of the same block on the same date.** Fri 4 Dec 2026 holds one CES member in BOTH CES slots, so
   Used counts one day twice and Remaining is one day low. Sweep every block for a name repeated on one row. **Owner's ruling
   [29 Nov 2026]: the second slot should read `Available`** — one day of leave, and nobody else's day missing (`double-slot`, §6). The sheet
   counts two until the clerks correct it.
14. **A new year's file still holds LAST year's figures** (the 2027 file). Row 6 (hidden) keeps its c/f, its column E and a
   comment written in October 2025: read as 2027's, it invents leave. Use the person's other row. The three Dispatcher rows at
   24 are the same figure for the same people as in 2026, so their two days in lieu may be last year's too (§10 question 19).
   **In a new year's file, date every comment by its `dT` before believing it.**
15. **A Total typed over its formula** (2027 file). Row 54 has a carry-forward of 3 and an allowance of 34, and its Total is a
   typed 34, so Remaining is 3 low. The script refuses the file; the working copy (§6) put the column's own sum back.
16. **New starters' rows with a typed Total and a BLANK allowance** (2027 file). Rows 78 and 79 (Dispatchers) hold 22 in
   column F and nothing in D, and row 77 is a spacer counting `VACANT`. The script refuses all three; the working copy put
   each row's own Total in D. Their COUNTIF ranges, and row 76's, also start one to four rows LOW (`I3` to `I6`), so leave
   booked there in the first days of January is not counted.

---

## 9 · Where the app and the workbook legitimately disagree

The app counts AL from **Firestore overrides**; the workbook counts from **quota slots plus a hand-typed column**. Equality is
not the test — *explained* difference is.

| Difference | Direction | Why |
|---|---|---|
| **Over-quota days** | app shows **more** remaining | Real leave that exists only in column E, until it is recorded in the app (§5). |
| **Sundays inside a block** | agree (both exclude) | Both refuse leave on an uncontracted day. |
| **A SWAPPED working day booked off** | app shows **more** remaining | The commonest real cause [owner, 14 Sep 2026] — see below. |
| **Carry-forward** | app shows **less** entitlement | `getALEntitlement` has no c/f input. The app works **per DAY** [owner, 3 Nov 2026]: a January leave day counts against the new year unless it carries `leaveYear: <year − 1>` (docs/DATA_MODEL.md), set in the Admin AL card's "Which year's allowance" panel, or on the Annual Leave sheet card for a day its Save adds. A member may move their OWN days, a manager or the admin anyone's; there is no lock on 31 January; the one limit is **no more than the previous year has left**. The workbook does the opposite: it ADDS the carried days to the new year's allowance (c/f) and counts them in the new year's grid. **2027's REMAINING agrees; 2026's differs by exactly the carried days**: expect the app's 2026 used to exceed the sheet's by the moved days, and its 2027 used to fall short by the same. |
| **Leave given back on a new line** | app shows **less** leave | Until the clerks' workbook is changed to match: NEW_LINK_START.md → "Booked leave on a new line". A day the card asks about there was given back, not swapped. |
| **Pro-rated joining year** | should agree | The workbook's allowance for a joiner — column D, or D less the undated part of column E (§5) — should equal the app's `proRatedAL[2026]`. The cheapest real check here. |
| **Dispatcher lieu days** | **agree** | **The app follows the sheet's figure** [owner, 29 Nov 2026]: a Dispatcher's allowance is 22 (or the joining year's `proRatedAL`) plus the days in lieu the clerks credit, held on the member's row as `lieuDays: { <year>: n }` (`al-contract.js`). On the 27 Nov 2026 copy three Dispatcher rows read 24 (22 and 2 in lieu) and the rest 22. A new figure comes in through the leave sheet uploader, whose Save stores it (`alAllowances`); a hand edit of `lieuDays` is only the fallback, and nothing in a day's record moves either (MAINTENANCE_CALENDAR.md → "Each new leave workbook"). **Transcribe the clerks' count less a worked 26 December**, which the app adds itself (below); a substitute bank holiday such as Mon 28 Dec 2026 stays in. |
| **Employee of the Month** | **BOTH may show less entitlement** | One extra AL day per award [owner, 14 Sep 2026]. **PARKED** — see below. |
| **Leavers** | app may show a stale row | A leaver is `hidden` in the app but keeps their workbook row and figures. |
| **A grade change, and a move into management** | app may show **no figures at all** | The sheet keeps a member in their old grade's row until the clerks move them. The app judges each year by the grade held on 31 December, or, where that is Management, the most recent graded post held during the year (`allowanceRole`, `al-contract.js` — owner, 16 Nov 2026: "role at the time"). So **a member who becomes a MANAGER keeps the figure of the year they moved in**, but has none for any later year (`null`) and is off every staff list. For those years check the sheet only, and say so rather than reporting a mismatch. |
| **Christmas Day and Boxing Day** | agree on the counts | The workbook marks both days `Closed`, so neither is counted (§4). **The owner's rule [5 Nov 2026]:** anyone due at work on either day by their pattern — a named shift, never a Sunday — is on leave that costs them nothing, and the app SHOWS it as annual leave, marked as not counted (`christmas-leave.js`, derived from the pattern and never stored). **A SPARE day there is a rest day, not due at work** [owner, 19 Nov 2026: the two days "cannot be spare days even if they fall in a usually spare week"]. Leave somebody records on either day is not counted either. The published Christmas-week roster shows nothing for Christmas Day [owner], so no import sits over it. |
| **A Boxing Day WORKED by somebody due to work it** | check | **The owner's rule [5 Nov 2026]:** they earn **one annual-leave day in lieu**, a Dispatcher as a CEA or CES does. Somebody who works it from a rest day earns none; it is overtime. **The app adds it to the NEXT year's allowance** [owner, 15 Nov 2026], because the roster clerk says the day is valid for one year: a Boxing Day worked in 2026 is a day in 2027's — **unless leave from 27 December that the Boxing Day's own year cannot cover uses it there** [owner, 25 Nov 2026; `boxingDayLieuYear`], when it is in that year's figure and not the next. It is read through `entitlementFor` (`boxingDayLieuDays`), so a `lieuDays` figure must leave it out. Whether the workbook's allowance carries it, and on which year's row, is **[unknown]** (§10, question 13); if on the Boxing Day's own row, the two differ by a day across the New Year and agree over the two years. 26 Dec is not always the bank holiday: in 2026 the holiday moves to Monday 28 Dec, an ordinary one. |
| **A Spare week off** | **check** | **The owner's rule [21–22 Nov 2026]:** a whole Spare week off costs **4 days**: each day costs one, and a week stops costing at four. **The cap follows the week as rostered**, so days an upload has since given named shifts count towards the four. **CEA and CES only**: a Dispatcher's Spare days cost one each (`pastSpareWeekCap`, `al-entitlement.js`). A day past the four is the comparison's own state, `spare-week`: explained, not one that needs a look. How the clerks book one: question 17. |

### Employee of the Month — one extra day, held nowhere [owner, 14 Sep 2026] — **PARKED**

> **Do not act on this section.** The owner: *"We will revisit that thought another day."*

The Employee of the Month gets **one extra day of annual leave**. It changes what a NEGATIVE remaining means: **a person with
one award has an entitlement of 33, so taking 33 days is exactly correct and the −1 is an artefact of an allowance column
that cannot express it.** Never guess at that in front of a member.

Neither system holds it: the workbook's allowance is a flat 32 for every CEA row, and the app's figure is the grade's
(`getALEntitlement`) unless the clerks' sheet figure is stored (`alAllowances`), so it holds an award only if the sheet does.

**To decide, when it IS revisited** (with carry-forward, the same SHAPE): whether the award is recorded per member and per
year, whether it sits on top of the grade's base, and which system is of record — if the allowance column starts reading 33
for some people, every reconciliation here has to read it rather than assume the grade default.

### A rest-day AL booking is usually a SWAP, and the app can hold it

A member who swaps working days and then books the swapped-in day off has real leave on a day their base roster calls rest
[owner, 14 Sep 2026]. The app models this (VAL-AL-001, `override-utils.js`): *annual leave reaches a rest day ONLY where a member has
swapped working days and then books the swapped-in day off.* An `annual_leave` doc carries `replacedType`, the only surviving
record of what it covered, and `'shift'` makes the day count. **So where the swap was never recorded, this is a DATA gap, not
a defect**, and any member who swaps and books is under-counted by the app until it is.

**Never diagnose a rest-day difference without the override map.** `consumesEntitlement(member, date, ovByDate)` reads a
swapped-in day as a rest day when the map is omitted, which manufactures the very discrepancy you are looking for.

**Fixing such a date is ONE re-save of the AL.** Pick AL on the date in Change a Shift: the row WARNS (`restDayLeaveDates` in
`al-swapped-days.js`). Press **Use a leave day** and Save, and the write stamps `replacedType: 'shift'`
(`replacedTypeForSwap`). Until it is pressed, Save refuses the day; the leave range card skips it.

| State | `replacedType` | Counts? |
|---|---|---|
| AL alone, on a rest-day base | `null` | **no** |
| …the AL re-saved with **Use a leave day** | `'shift'` | **yes** ✓ |

**Differences can cancel out**: one member's app record held 2 May where the workbook held 14 May, so every total on both
sides agreed while two dates did not. **Report the DATES, never a count.**

### The monthly reconciliation pass — suggested shape

1. Read `New Marylebone Totals` rows; flag duplicate names before anything else.
2. Map names to the app roster (§7); report anybody unmatched in either direction.
3. For each person: workbook allowance vs the app's, `entitlementFor` — `getALEntitlement` (the stored sheet figure, else
   grade, `proRatedAL`, `lieuDays`) plus any Boxing Day lieu day the year holds. Allowance disagreements are worth chasing:
   they are wrong all year.
4. For each person: workbook grid days + column E vs the app's recorded AL days.
5. Report the **dates** that differ. A count cannot be acted on.

**Run the app's OWN figures over the sheet before comparing.** Build each person's sheet days — grid and dated column E — as
`annual_leave` overrides and call `alPosition({ overrides, member, year, todayStr })` (`al-entitlement.js`). That is what the
app SHOULD show if it holds exactly those days, with every rule applied; compare the app with THAT, and what is left is a
recording difference, each one a date. **`consumesEntitlement(member, date)` takes the date as an ISO string** — handed a
`Date`, it reports every day as uncounted.

---

## 10 · Open questions for the owner

**Ask them** when the workbook is next uploaded, and strike an answered one here. Several change what a figure MEANS. The
numbers are cited from code, so they never move.

1. ~~The person not on the app roster (§8 defect 3)~~ **[owner]: a leaver.**
2. ~~The initial mismatches (§7)~~ **[owner]: the same people.**
3. **Duplicate rows** — is one of each pair authoritative, or is that just untidiness to be ignored?
4. ~~Dispatcher allowance~~ **[owner]: it includes the days in lieu the clerks credit** (§9).
5. ~~**Carry-forward**~~ **[owner]:** the app models it per day (§9); a January 2026 day can come out of 2025's allowance
   until 31 December 2026. On the 2026 sheet such a day reads `carried` while column C covers it, `other-year` beyond
   (`al-leave-compare.js`). A January day a Save adds has the choice on the card, one the app holds in Admin.
6. **`Marylebone Block`** — what is the Week 1–4 grid for?
7. **Column E** — is "granted when the quota was full" the right description, and is the pre-June lump a separate, deliberate
   use of the same column?
8. **Who owns the file** — is the copy uploaded here always current, and does anybody edit it besides the roster clerks?
9. **Row 17's E17 should read 1** (§8 defect 7) — is that a correction for the clerks to make? Until it is made, that row
   reads 0 where the true figure is −1.
10. **Is anybody tracking the rows at −1** (§8 defect 2, and row 17)? Employee of the Month (§9, parked) is a likely
   explanation. **Do not describe any of them as over their entitlement until it is settled.**
11. **Row 17's two mid-May dates** are rest days on that member's pattern, so the app refuses them while the workbook counts
   them. Swapped working days (§9), or did the published roster that week differ? **The workbook CANNOT answer this**: the
   sheet has no concept of a rest day. The evidence is that week's published roster, or the member. **The two answers differ
   materially:** a swap means they really are at 33 of 32; genuine rest days mean the clerks deducted two days that cost
   nothing and they are at 31. **Worth asking of the other −1 rows too.**
12. **A `BLCEA` row for a member the app has on the main rotation** (`rosterType: 'main'`, §3). Is the app's `rosterType`
   stale, or the workbook's column? No leave figure changes (both say 32), but it is the line the app computes every shift
   from.
13. **The Boxing Day lieu day** (§9) — does the clerks' allowance column carry the extra day, and on the next year's row? The
   first one to check is 2027's, for Boxing Day 2026.
14. ~~**Dispatcher starters on one side only**~~ **[owner]:** trainees with no roster line are on the sheet and not the app, and
   an app starter can precede the sheet. **The two systems can each hold a starter the other does not, for a while.** Ask;
   never pair a starter row with an app member because the dates are close.
15. **Do the clerks know about §8 defects 9–11?** Each makes that person's Remaining wrong, silently.
16. ~~**A CEA starter row with nobody on the app roster**~~ **[owner]: a CEA in training** — question 14's case; the app
   carries a trainee once the owner asks (`/new-starter`).
17. **How does the grid record a Spare week off?** On the 27 Nov 2026 file, against each member's PATTERN, of 48 Spare weeks
   with any grid booking **none books all six days**; nine book exactly four and six book five, Monday to Friday. So the app's
   cap of four agrees with nine and is one day below the sheet in six. Is five, Monday to Friday, a rule the clerks apply, or
   had the published roster changed those weeks?
18. **Is an undated column-E day in the old file leave taken in the next January?** (§5).
19. **Are the 2027 Dispatcher figures of 24 really for 2027**, or copied from the 2026 file (§8 defect 14)? Until it is
   answered, do not confirm them on the Annual Leave sheet card: a Save stores them as the 2027 allowance.

---

## 11 · The uploader

**Built** [owner]: Operations → **Annual Leave sheet** checks a leave file made by `scripts/make-leave-file.mjs` against the
app, says where the two disagree and why, and, for each person the admin confirms, adds and removes leave to match the sheet.
What was decided and why: `docs/DECISIONS.md` → The annual leave uploader. How to run it: OPERATIONS_REFERENCE.md → "Checking
the clerks' leave sheet against the app".

---

## 12 · What has been learnt, and when

**THE LOG LIVES OUTSIDE THIS REPOSITORY, in `docs/AL_WORKBOOK.local.md` (gitignored).** It is the running record of every
reconciliation pass, and a personal-data file: it names colleagues against their leave. `docs/` is served by the GitHub Pages
mirror, so it cannot live in the tree — the rule `payroll-anonymity.test.mjs` holds for payslips: **keep the arithmetic, drop
the attribution**.

**So this file names nobody**: only the figures a rule needs, and no reason for any absence. The guard reads the workbook's
spelling (`Surname . I`, any initial, the hyphen-shortened form) as well as the app's `I. Surname`. A fresh checkout starts
without the log; the owner keeps it. Earlier, named versions are still in git HISTORY (`KNOWN_LIMITATIONS.md` → "Named
colleagues' leave figures remain in git history"); whether to rewrite it is the owner's call.

**Keep writing to both.** A personal learning goes into the owner's log, never here; a GENERAL one belongs in the section
above that it changes, without a name, with a line here.

| Date | General learning (no names) |
|---|---|
| 29 Nov 2026 | A Dispatcher's allowance on the sheet includes the days in lieu the clerks credit (§9). |
| 3 Dec 2026 | Column E can count a dated day the grid also holds (§5). Both rulings are questions the leave file carries, and an early-January date is settled by its comment's `dT` (§6). |
| 12 Dec 2026 | Column E can rise between copies with no dated days behind it (§8 defect 5). |
| 22 Dec 2026 | The first 2027 file: a copy of the old one, carrying stale figures (§8 defects 14 to 16); `N/A` slots can name people in comments (§5). |
