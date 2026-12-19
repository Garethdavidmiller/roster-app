# AL_WORKBOOK.md — the depot annual-leave workbook

*Started 8 Sep 2026. Not version-stamped; not a runtime asset.*

**Reached by `/al-workbook`**, which is the trigger that should bring you here when the workbook is uploaded or somebody's leave is asked about. The skill holds no knowledge of its own — it exists because §0 was broken twice by sessions that had this file and read it too late.

> ## ⚠️ THIS IS A WORK IN PROGRESS, NOT A SPECIFICATION
>
> **Nothing here is a definitive reading of the workbook.** It is what one session worked out by
> reading the file for an afternoon, and the owner has confirmed almost none of it. Several
> statements below will turn out to be wrong. Treat every one as a starting point to be checked
> against the file in front of you, never as a fact you can quote back.
>
> **It is meant to get better every time the workbook is uploaded.** The owner uploads it into a
> session, asks questions of it, and the answers to those questions are what turns an
> `[inferred]` into a `[measured]` and closes an open question. **That improvement only happens if
> the session does it** — so:
>
> - **Ask.** When something does not add up, or an assumption is load-bearing and unconfirmed,
>   put the question to the owner rather than picking the likelier reading and moving on.
> - **Point things out.** A duplicate row, a person in one system and not the other, a figure that
>   changed since last time — say so, even when it was not what was asked.
> - **Write it back HERE, in the same session.** An answer that stays in the chat is lost; the
>   next session re-asks it. Update the section, strike the open question, move the marker.
> - **Record what changed** in §12, so the owner can see the understanding growing.

**Evidence markers, used on every claim:** **[measured]** = read out of the file this session or a
previous one. **[inferred]** = the best reading of measured facts, and NOT confirmed by the owner.
**[unknown]** = neither, and stated as unknown rather than guessed.

**This file names nobody** (§12). Every example below is "a member" or a workbook ROW number, and it
must stay that way: `docs/` is served publicly by the GitHub Pages mirror.

---

## 0 · THE RULE THAT MUST NOT BE GOT WRONG

**When asked for a person's annual leave, the over-quota days are part of the answer.**

A day recorded in the `AL over depot quota` column is real annual leave. The person is off work, it
is deducted from their entitlement, and it is **invisible in the calendar grid** — so any answer
built only from the grid is short by exactly those days and reads as complete. That has already
happened once (8 Sep 2026: nineteen days reported for a member where the true figure was twenty, with
Christmas Eve missing from the middle of a block).

So, before answering any question about somebody's leave:

1. **Read their column E first**, not last, and read its threaded comment for the dates (§5, §6).
2. **List the over-quota days alongside the grid days**, in date order, marked as over-quota — never
   as a footnote, and never merely as a total.
3. If column E has a value whose comment cannot be read, or does not name dates, **say so in the
   answer**. An unexplained deduction is a question for the owner, not a rounding error.
4. **Give the days the person is actually away**, marking which ones cost entitlement — Sundays and
   Closed days sit inside blocks and cost nothing, but leaving them out hands the reader a gap that
   does not exist in their life (§4).

---

## 1 · What the workbook actually is

It is **the depot's leave-quota grid**, not a leave register. Chiltern limits how many people may be
off on any one day at any one location, and the workbook's job is to allocate those slots. Counting
how much leave somebody has taken is a *by-product* of that allocation — which is the single most
important thing to understand about it, and the source of every discrepancy in §9.

It covers the whole Chiltern estate (West Midlands, Warwickshire, Oxfordshire, Bi-Ox, South Bucks,
North Bucks and Marylebone). **Only the Marylebone sheets are ours.** [measured]

It is maintained by the roster clerks, not by the app. The threaded comments are signed by **two
roster clerks** [measured] — one is on the app roster as a Management account; the other is not on
it at all.

**Hash the file before reading it** [measured, 14 Nov 2026]. An upload can be byte-for-byte a file
already read — the 14 Nov upload was the 8 Nov one again (SHA-256) — and `docProps/core.xml` →
`dcterms:modified` gives the clerks' last save, which is the date every figure in it is AS OF (6 Nov
2026 for that file). Say both in the answer: leave booked after that save can be in the app and not
in the sheet, and reads as a discrepancy that is not one. **Keep the previous upload, or its leave
file, until the next one is read** [29 Nov 2026]: the 29 Nov upload (saved 27 Nov) arrived in a fresh
container with neither the earlier workbook nor the answers file, so nothing could be compared
file-to-file, and every carried answer came back as a question.

---

## 2 · Which sheets to read — and the decoy

| Sheet | Use it? | What it is |
|---|---|---|
| **`New Marylebone Calendar`** | ✅ **yes** | The 2026 quota grid. Runs 1 Jan 2026 → 2 Jan 2027, one row per date. [measured] |
| **`New Marylebone Totals`** | ✅ **yes** | One row per person: allowance, used, remaining. [measured] |
| `Marylebone Calendar` | ❌ **no** | **A 2021 sheet.** Its dates begin 1 Jan 2021 and it holds people who have long left. It is the single easiest mistake to make in this workbook, because the name looks more canonical than the one you want. [measured] |
| `Marylebone Totals` | ❌ no | The 2021 counterpart. Its over-quota column is headed **"AL over allocation"** — the older wording, and useful corroboration of what the column means. [measured] |
| `Marylebone Block` | ⚠️ barely examined | A per-person Week 1–4 grid, same four-state legend. Purpose still not established [unknown] — but it names each person's LINE in the column beside them (`Surname . I` → `MYB CSA`) [measured, 14 Sep 2026], and it carries the same duplicate rows the totals sheet does. |
| Every other location's sheets | ❌ no | Other depots. |

---

## 3 · How one person's figure is built

Each row of `New Marylebone Totals` is:

| Col | Header | Source |
|---|---|---|
| A | Role | typed — `CEA` · `BLCEA` · `CES` · `DISP`. **`BLCEA` is the LINE, not the CONTRACT** [measured, 14 Sep 2026]: a `BLCEA` row can carry an allowance of **32**, and the app has that member as a plain CEA with `bilingualContract: false` — which agrees. Read as a contract it predicts 34 (CLAUDE.md's bilingual entitlement) and reports a false disagreement against a workbook that is right. A plain CEA is routinely placed on a bilingual line until a CEA one frees up, so this column cannot answer the entitlement question; `bilingualContract` in the app can. **Corroborated across ALL SEVEN `BLCEA` rows, 14 Sep 2026** — five carry an allowance of 32 and two carry 34, and that split matches `bilingualContract` in the app exactly, 7/7. So the workbook and the app agree on who holds the contract; it is the ROLE COLUMN that does not answer the question. **And it does not always agree with the app on the LINE either** [measured, 1 Oct 2026]: one `BLCEA` row belongs to a member the app has on the MAIN rotation (`rosterType: 'main'`). Either the column is stale or the app is; only the owner can say, so ask rather than pick (§10, question 12). |
| B | Name | typed — `Surname . I` (see §7) |
| C | c/f previous year | typed |
| D | AL allowance | typed — **not always the joining-year figure**: a recent joiner's row keeps the full grade figure here and pro-rates in column E (§5) |
| E | **AL over depot quota** | **typed** — see §5 |
| F | Total | `=C+D` |
| G | Used | `=COUNTIF('New Marylebone Calendar'!<range>,"<name>")` |
| H | Remaining | `=F-(G+E)` |

**The formula that surprises people is H.** Remaining is *not* allowance minus used. Column E is
deducted as well:

```
Remaining = (c/f + allowance) − (days found in the grid + days recorded over quota)
```

**The COUNTIF range differs by grade**, because each grade has its own block of slot columns
[measured]:

| Grade block | Calendar columns | Slots per day |
|---|---|---|
| CEA and Bilingual CEA | **C–F** | 4 |
| CES | **G–H** | 2 |
| Dispatchers | **I–J** | 2 |

Never count a name across the whole sheet — a CES name inside the CEA block would be somebody
else's row, and the reverse would double-count.

---

## 4 · The grid, and the four cell states

Every cell in a grade block is one slot on one date, holding a name or one of four states.
`Available` · `Pending` · `N/A` · `Closed` are listed as a legend at the top of each block.
[measured]

Two states matter when counting:

- **`Closed`** — the slot does not exist that day. Christmas Day and Boxing Day are Closed right
  across every block. [measured]
- **`N/A`** — not bookable. **Sundays are the big one:** Sunday rows carry no slots, and where a
  person's leave block spans a Sunday the clerk writes their name into the cell as free text —
  `N/A <I> <Surname>` — so the block reads continuously on the page. [measured]

**Those free-text Sunday tags are never counted, and must never be counted.** `COUNTIF` looks for
the exact `Surname . I` form, so `N/A <I> <Surname>` does not match. That is correct and it agrees
with the app: Sundays are uncontracted, and the app refuses an AL override on one
(`SUNDAY_FORBIDDEN_TYPES` in `override-utils.js`).

**But a PLAIN name in a Sunday cell IS counted** [measured, 14 Nov 2026]. One Sunday carries a
member's `Surname . I` with no `N/A` — the first day of a block that runs into the Monday — and
`COUNTIF` matches it, so the sheet deducts a Sunday the app can never hold. It is the only one in the
6 Nov file. Sweep Sundays for plain names before trusting a row's Used figure.

**But they still belong in an answer.** When listing somebody's leave, give the days they are
*away*, marking which are deducted — a member reading "27 Jun, then 29 Jun–2 Jul" has been handed a
gap that does not exist in their life. This was got wrong once (8 Sep 2026) and is worth not
repeating.

> ## ⚠️ ADD THE TABLE UP BEFORE YOU SEND IT — blocks LOSE the isolated day
>
> [14 Sep 2026] Grouping the days into blocks of absence is right, and it has its own failure mode:
> **a single day with nothing either side of it has no block to join, and drops out.** One member's
> isolated Saturday vanished between the extraction and the table, beside a correct total. The check
> is one line:
>
> **Count the DISTINCT dates in the answer. The set must equal the grid days plus column E — not
> just the total, the SET.**
>
> Do it before sending, every time — the reader cannot perform it, because the grid total is not in
> front of them. Note the asymmetry too: a lost day makes the answer look TIDIER, since an isolated
> single day is the untidy row a summary wants to drop.
>
> **A TOTAL IS NOT ENOUGH** [14 Sep 2026]: a table that **dropped one date and listed another twice**
> nets to zero, so the total reads correctly over two errors. Compare the SET of dates, and a
> duplicate is as visible as a gap.

> **A Sunday tag does not always sit INSIDE a block, and the day is not always a rest day.**
> [measured, 14 Sep 2026] Both halves of the sentence above can fail at once. One member is tagged
> on a Sunday that **opens** their absence — the next grid day is the Monday, and there is nothing
> before it — and their base roster has them **rostered to work that Sunday**. They were away from a
> real shift.
>
> That is a reconciliation trap pointing the opposite way from the over-quota one. Over-quota days
> are leave the GRID cannot show; this is a day the **APP** cannot show — `SUNDAY_FORBIDDEN_TYPES`
> refuses an AL override on any Sunday, so the app will display a rostered Sunday shift with
> nothing recorded against it while the workbook says the person was off. Neither side is wrong;
> they are answering different questions, and a straight date-for-date comparison will report a
> discrepancy that is not one.
>
> **COUNTED IN FULL, 14 Sep 2026** [measured].
> Every free-text tag in the CEA block was extracted and classified against each person's own base
> roster. **All 75 of them**, not the handful belonging to whoever was asked about that afternoon:
>
> | The member's base roster that Sunday | Tags | Share |
> |---|---|---|
> | a NAMED SHIFT | 31 | 41% |
> | a SPARE day | 21 | 28% |
> | a REST day | 23 | 31% |
> | **contracted — named shift or spare** | **52** | **69%** |
>
> **The named-shift case is a MINORITY** (41%). Running tallies built from whoever happened to be
> asked about said "a majority" four times over: a population question needs the whole count.
>
> **⚠️ THE CENSUS IS AGAINST THE PATTERN, NOT AGAINST WHAT WAS PUBLISHED — so a "named shift"
> here is not proof the person was rostered one.** [owner, 14 Sep 2026] Three tagged Sundays thought
> missing were **"already on the roster"**. `getBaseShift` returns the member's ROTATING PATTERN; the roster the
> depot actually publishes each week can change any day of it, and the roster import writes those
> changes into the app as overrides. So a tag can sit on a pattern shift that the published week had
> already made a rest day — the person is off, the app shows it, and nothing is missing from
> anybody's answer.
>
> Two consequences, and the first is the one that bites:
>
> - **A tagged Sunday is NOT automatically a hole in the app.** Before reporting one as a day the
>   app structurally cannot hold, check whether the published roster already covers it. It is invisible
>   to the app only where the published week really did roster the person a shift.
> - **The 31 "named shift" tags are an UPPER BOUND on the rostered case**, not a count of it. Some
>   number of them were changed on the published roster. The 23 rest-day tags are firmer — a
>   pattern rest day is rarely turned into work without an RDW — so if anything the true
>   named-shift share is **below** 41%, which moves the conclusion further in the direction it
>   already went.
>
> **Settling it needs the OVERRIDES, not the pattern**, which means reading Firestore rather than
> `roster-data.js`. That is the check to run the next time this is in front of somebody who can:
> resolve each of the 75 tag dates through `resolveEffectiveShift` with the override map loaded,
> and the census becomes exact. Until then, report the tag and the pattern, and say which it is.
>
> **RE-COUNTED ON THE 6 NOV FILE, ALL THREE GRADES** [measured, 14 Nov 2026]. 173 tags: 82 in the
> CEA block, 58 CES and 33 Dispatcher. The app's pattern was read for 171 of them (the other two are
> leavers'): a named shift on 83, spare on 32 and a rest day on 56, so **two in three are contracted**. The
> CEA block alone (81) reads 32 / 24 / 25: contracted 69%, as on 14 Sep. It is still the pattern and
> not the published roster, so the caveat above stands.

> **ASK "was the member DUE AT WORK", not "was a shift named".** SPARE is contracted — the person
> is expected at the station — so being away from one is being away from work exactly as a named
> shift is. That reading gives **69%, better than two in three**, and it is the one that answers
> the member's question. Keep the three-way split only for reconciling against the grid.
>
> **A tag can stand COMPLETELY ALONE, and a block can be missing one** [measured, 14 Sep 2026].
> Two members each have a Sunday tagged with no grid day anywhere near it, in weeks of solid
> working shifts — one-day absences from a rostered Sunday that neither the app nor the grid can
> show. The mirror is just as common: rostered Sundays adjacent to leave that are NOT tagged, and
> one member has several rostered or spare Sundays touching their blocks of which only some carry
> a tag. **Tagging is at the clerk's discretion and is not applied consistently.** An absent tag is
> silence, not evidence the person worked — §0 step 3 applies.
>
> The instruction is unchanged and is the point: **check the base roster every time**, because the
> tag itself tells you nothing about which kind it is — and only the contracted kinds (a named
> shift or a spare day) are days the member was away from actual work.
>
> So: **do not assume a tagged Sunday is a rest day, and do not assume it is mid-block.** Check the
> base roster. Where the person was rostered, say they were away from a shift and that it cost no
> entitlement — do not silently drop it because the app has no way to hold it.

---

## 5 · "AL over depot quota" — the column that is not in the grid

*These days go in the answer. §0 is the rule; this is the mechanism.*

**What it is [inferred, strongly]:** annual leave that was **granted on a day the quota was already
full**, so there was no slot to write the name in. It is deducted from Remaining without ever
appearing in the calendar.

**Where the dates live — and the trap.** Each column-E value carries a **threaded comment naming the
date(s)**. The comment count matches the value in every case checked. [measured]

> **`openpyxl` DOES show these — the earlier note here was wrong.** [measured, 14 Sep 2026,
> openpyxl 3.1.5] `cell.comment.text` returns Excel's legacy placeholder *and then the body*, as
> `…Learn more: <url>\n\nComment:\n    24/12`, with any replies appended as `Reply:\n    …`.
> Checked against `xl/threadedComments/` for all sixteen column-E comments on the totals sheet: the
> text matches, including the multi-date and reply cases. So a one-liner scan is enough to FIND the
> dates, and §6's XML route is the cross-check rather than the only way in.
>
> The original claim ("returns only the placeholder") is what produced a confident, wrong "there is
> no explanation anywhere in the workbook" on 8 Sep. Keep the lesson, drop the mechanism: **the
> danger was answering without looking, not the library.**

**Worked example — one member, 2026.** Their comment reads `24/12`, and the grid says why: on
Thu 24 Dec 2026 all four CEA slots (C–F) already hold a name. The member is booked 22 and 23 Dec,
then 28 and 29 Dec — Christmas Eve sits in the middle of one continuous absence and was granted as a
fifth person, over quota. Their year is **the grid days + 24 Dec**, and an answer built from the grid
alone is one day short.

**The exception to the pattern.** One value is a lump with no dates: a comment reading
`A/L FROM PRE JUNE 2026` [measured]. So column E is *also* used for a balance carried in from
elsewhere. Read the comment before assuming the value means over-quota days.

> **COLUMN E ALSO PRO-RATES A JOINER — and then the allowance column overstates them**
> [measured, 8 Nov 2026]. Three recent joiners' rows (8, 68 and 76) keep column D at the FULL grade
> figure (32 for a CEA, 22 for a Dispatcher) and carry the reduction in column E. The threaded
> comment gives the start date (`STARTED 5/10`, `STARTED 28/09`) and, on one row, the joining
> allowance in words (`STARTED ON 20/09 9 DAYS LEAVE ALLOWANCE`). That row ALSO has two dated
> over-quota days as REPLIES in the same thread, so its E is the reduction plus those days
> (25 = 23 + 2), and only the comment says which part is which:
>
> ```
> joining-year allowance = D − (E − dated over-quota days)      e.g. 32 − (25 − 2) = 9
> ```
>
> `Remaining` still comes out right, because the formula deducts the whole of E. An earlier
> joiner's row (73) does it the other way, with the pro-rated figure typed straight into D — so
> **both conventions are live in the same sheet**, and neither is marked. Read the comment on every
> joiner's row before quoting an allowance, and before the §9 check against `proRatedAL`.
>
> **The start date can sit on the ALLOWANCE cell too** [measured, 14 Nov 2026]. Row 76 carries it
> twice: as the `STARTED` comment on E76, and as a second comment on **D76** giving the same date. It
> is the only comment on the totals sheet outside column E. It is not leave, so the method does not
> count it, but it is the start date a `/new-starter` needs. `scripts/make-leave-file.mjs` reports
> any such comment for reading by hand rather than reading it itself.

**The pattern holds TEN FOR TEN** [measured, 14 Sep 2026]. Every dated over-quota comment checked —
ten dates across eight members, one of whom has three — falls on a date whose four CEA slots are
already full, exactly as on 24 Dec, with no exceptions. That is as close to confirming the
`[inferred]` meaning of column E as the file alone can get; it still wants the owner's word.

**And THIRTY-THREE FOR THIRTY-THREE, across every grade** [measured, 14 Nov 2026], once "full" is
read as **no AVAILABLE slot** rather than "every slot holds a name". A slot marked `Closed` or `N/A`
does not exist that day, so a two-slot CES or Dispatcher block holding one name and one `Closed` is
full. Read that way, every dated over-quota day in the sheet — 33 dates across 22 rows — falls on a
day its grade had no slot left to give. A check that demands a name in every slot reports seven of
them as exceptions, and none of them is one.

> ## ✅ §0 CONFIRMED AGAINST THE APP'S OWN FIGURE — the first time, 14 Sep 2026
>
> Everything above was reasoning: column E is deducted, so an answer built from the grid alone is
> short by exactly those days. The owner then read one member's balance off the **app** and got
> **7 remaining** where the workbook says **6**.
>
> ```
> app:       32 allowance − 25 grid days                  = 7
> workbook:  32 allowance − (25 grid days + 1 over quota)  = 6
> ```
>
> **The gap is one day and it is the over-quota day** — the date the comment names, on a day whose
> four CEA slots are full. No other explanation fits: every one of the grid days lands on a
> contracted day, so the app counts them all and cannot be short for any other reason.
>
> **The APP is short too, permanently**, because nothing ever writes the over-quota day into it. So:
>
> - **An over-quota day should be RECORDED in the app as annual leave**, not just mentioned in the
>   answer. Until it is, that member's balance stays one day generous for the rest of the year and
>   the discrepancy re-appears every time anybody checks.
> - **A one-day gap between the app and the sheet is column E until proved otherwise.** It is the
>   first thing to check, not the last, and it will usually be the whole difference.
> - **Every member carrying a column-E value is in this state until somebody enters it** — worth
>   clearing in one pass rather than one question at a time.
> - Where the pattern makes the day a REST day, recording it hits the swap question
>   (`al-swapped-days.js`) and the answer is that it was a working day taken as leave.

> **A COLUMN-E CELL CAN HOLD SEVERAL DATES, AS A COMMENT THREAD** [measured, 14 Sep 2026].
> One column-E cell holds **3**, and the comment is a thread: the body names one date and two
> REPLIES add the other two. **Read the replies, not just the body** — taking the first line alone
> would have found one date for a cell worth three, and the answer would have been two days short
> with nothing to show for it.
>
> **And the punctuation varies inside one thread.** The third date is written `19.08`, with a full
> stop where the other two use a slash. Same `DD/MM` order, different separator, in the same cell.
> Any mechanical read of these comments must accept both; a human reading them will not notice.
> **But the full stop only between two-digit parts** (`19.08`, `21.10.2026`): a quantity such as
> `1.5 DAYS` is not the first of May. The leave script reads it that way since the 14 Nov review.

> **A COMMENT CAN NAME A DATE THE GRID ALSO HOLDS** [measured, 14 Nov 2026]. One thread names three
> dates against an E of 2, and the third date is also in the grid, in that member's own name: granted
> over quota, then given a slot when one freed. **E is right** — it counts the dated days NOT in the
> grid. Count such a day once, from the grid, and check a comment's dates against the grid before
> reporting a comment-versus-value mismatch, or the answer gains a day and the sheet takes the blame.
>
> **…and E can count that day TOO** [measured, 3 Dec 2026]. One Dispatcher thread names three December
> dates against an E of 3, and the first of them is also in the grid in that member's name. The other
> two fall on days with no slot left. So E counts a day the grid already counts: it was not reduced when
> a slot freed. The sheet's Remaining is then one day LOW. The app is right, and the difference is not
> leave. The script checks [4 Dec 2026]: the day is `countedTwice`, given back in the corrected figure.
>
> **A `DD/MM` in the first days of January can be EITHER January** — the grid runs into the next one
> (§2) [measured, 14 Nov 2026]. The same thread opens with `02/01`, then a reply `21/12 22/12`. Read as
> this year's because the thread's other dates are, it sits beside a grid day of the member's own on
> 3 January; read as next year's, it sits two days after their 29–31 December. Both fit. The leave
> script settles such a date by a date BESIDE it (`02/01 03/01`) or by when it was written (§6).
>
> **The thread's own timestamps can settle it** [measured, 29 Nov 2026]. Every threaded comment carries
> `dT`, when it was written. The `02/01` above was written on **3 Oct 2025**; a clerk records leave
> ahead of time, not a year ahead, so the earlier January is the reading. **And the grid agrees**:
> 2 Jan 2026 has all four CEA slots full, while 2 Jan 2027 is `Closed` in every slot. **The owner
> confirmed it the same day: 2 January 2026.** The leave script reads `dT` since 3 Dec 2026 (§6).
>
> **A joiner's START DATE is a date in the same comment** (`STARTED ON 20/09`, `START DATE 19/10`). A
> mechanical scan for `DD/MM` must drop the START date — the first date after the word — or it lists
> the start date as a day of leave. **It must drop nothing else.** An entry that gives another date
> beside its start date (`STARTED 05/10, A/L 24/12`) may be naming a day of leave, so the leave script
> stops on it and names the row rather than guess (14 Nov 2026). None does today: every joiner's other
> dates are replies of their own.

**Nothing in the grid marks an over-quota day.** It is only in column E and its comment. Do not go
hunting for a fifth name on a date — there isn't one.

---

## 6 · Reading it mechanically

```python
import openpyxl
wb  = openpyxl.load_workbook(path, data_only=True)   # values
wbf = openpyxl.load_workbook(path)                   # formulas — needed for the COUNTIF ranges
```

**On `New Marylebone Calendar`, column A is the WEEKDAY NAME and column B is the DATE** [measured,
1 Oct 2026]; row 1 is the block headers and the dates start on row 2 (1 Jan 2026). Reading column A
for the date gives you "Thursday". **A fresh container may not have `openpyxl`** — `pip install
openpyxl` first; it is not a project dependency and should not become one.

Threaded comments (the part `openpyxl` hides):

```python
import glob, zipfile, xml.etree.ElementTree as ET
# unzip 'xl/threadedComments/*' and 'xl/persons/*' out of the .xlsx first
persons = {p.get('id'): p.get('displayName')
           for f in glob.glob('xl/persons/*.xml') for p in ET.parse(f).getroot()}
for fn in glob.glob('xl/threadedComments/*.xml'):
    for c in ET.parse(fn).getroot():
        print(c.get('ref'), persons.get(c.get('personId')), ''.join(c.itertext()).strip())
```

There is one comment file per sheet and they are **not** named after the sheet.

> **SCOPE THEM TO THE SHEET, OR THE WORKBOOK WILL INVENT LEAVE.** [measured, 14 Sep 2026] Reading
> every `threadedComment*.xml` into one dict keyed by cell ref merges all 23 sheets, and the CALENDAR
> sheets carry hundreds of their own comments in the same columns. `E22` then came back as
> `['24/12', '27/02']` — which reads as two over-quota days for that member against a column value of
> **1**, and would have put a day of leave in February that nobody took. Scoped properly,
> `Totals!E22` is `['24/12']` alone; the `27/02` belongs to a calendar sheet.
>
> The reliable mapping is through the relationships, not by guessing from the refs:
> `xl/workbook.xml` + `xl/_rels/workbook.xml.rels` give sheet NAME → `sheetN.xml`, and
> `xl/worksheets/_rels/sheetN.xml.rels` names that sheet's `threadedCommentM.xml`. For this upload
> the totals sheet is `sheet22.xml` → `threadedComment15.xml`, but do not hardcode that — it is a
> property of the file, not of the workbook.

**To put the app's pattern beside a date, ask the app** [measured, 14 Nov 2026]. A Node script run
from the repository root can import `getBaseShift` and `isBankHoliday` from `roster-data.js`, and
scheduled roster moves are applied, so a member who changed line is read on the right one. Marking a
sheet day as one the app will not count, because it is a Sunday or a rest day on the pattern, agreed
exactly with `alPosition`'s own uncounted days on the 6 Nov file (16 of 16). Each check confirms the
other.

**Or let the script do the whole method** [14 Nov 2026]. `node scripts/make-leave-file.mjs` reads the
workbook the way this section and §7 describe, and writes the **leave file** that Operations → Annual
leave sheet checks against the app (`docs/DECISIONS.md` → The annual leave uploader; the usage line is in the script's
header). Its rules, in short:

- It **asks** about anything it cannot settle mechanically, such as a name, a duplicate row or a
  January date, and writes nothing until it has the answers. Since 15 Nov 2026 it also asks about a
  comment date in a shape it does not read (`24 Dec`, `Christmas Eve`, a half day), dates beside a blank
  count that have words with them (`NOT TAKEN`), and a carried name the roster now contradicts.
- A name is matched only within its own grade block (§3), and a **one-word Sunday tag never by
  itself**: §7 measured first names among the tags, so it is always asked, and the answer is carried.
- It **refuses** a workbook that is not shaped the way this file describes, and a person's row whose
  Used is blank while the row still holds a name or a column-E figure or comment.
- Its own count must equal the sheet's cached Used on **every** row, bar a ruling below.
- It will not write its output inside the repository.

**An early-January date is settled by WHEN its comment was written** [3 Dec 2026]. Each threaded
entry's `dT` is read (§5): the one reading within the twelve months after that entry (a reply by its
own) was written, or the 31 days before it, is the date. Written in early January, both readings fit,
so the time settles nothing (the real sheet has `02/01` written on 7 January). A date beside it still
settles it too; where they disagree, or neither does, it asks.

**The owner's rulings on §8 defects 10 and 13 are ANSWERS, and the leave file carries them**
[3 Dec 2026]. Each is a question of its own kind, keyed by the grade block and the row's spelling (and
a double slot's date), never by row:

| Question | Answers-file field and answer | What it does |
|---|---|---|
| `typed-used` | `typedUsed: { "<grade>\|<spelling>": "count-the-grid" }` | counts the row's days from the grid under its column-B spelling, in its own block, as if the COUNTIF were there |
| `double-slot` | `doubleSlots: { "<grade>\|<spelling>\|<YYYY-MM-DD>": "one-day" }` | one day of leave; the second slot read as Available |

Other answers are asked again. Still refused: a typed Used with no grade or `Surname . I`, or no
counted row of its grade; three slots on one date. Leavers and managers are not asked. Each ruling applied is recorded on the person in the leave file (`rulings`, file version 2;
version 1 files still read). The file's checks accept the printed Used differing from the days by
exactly the ruling, on that row only; the corrected Remaining gives it back, and the card says why. A later run with `--previous` applies a carried ruling without asking while
the situation is the same (same typed figure; same name, block and date); a changed figure is asked
again, and a ruling whose situation has gone is dropped with a note.

No working copy is needed for either. For any other ruled defect, edit a copy's sheet XML inside the
zip (**never re-save through `openpyxl`**: it drops every cached value), and say which cells changed.

On the 6 Nov copy it reproduced the hand reading of 14 Nov exactly. **The output names colleagues
against their leave, so it stays outside the repository** (§12), like the workbook itself.

---

## 7 · Names — the workbook's form vs the app's

The workbook writes **`Surname . I`**; the app writes **`I. Surname`**. Match on
(initial, surname), case-insensitively — and know the exceptions, because a naive match silently
drops people.

**Surnames the workbook changes** [measured] — three kinds, each seen at least once:

- **A double-barrelled surname shortened to the first part's initial** — `X-Surname . I` for the
  app's `I. Xxxx-Surname`. Two rows do this.
- **A surname spelled differently** from the app's — a letter dropped.
- **A surname spelled two ways within the same sheet** — the grid cells use one spelling and a
  free-text Sunday tag the other.

> ## ⚠️ EIGHT TAGS CARRY A FIRST NAME AND NOTHING ELSE — and a surname scan misses them entirely
>
> [measured, 14 Sep 2026] Of the 75 free-text Sunday tags in the CEA block, **three names appear as
> a bare first name with no surname and no initial**, across eight tags. Every mechanical scan this
> file has recommended matches on the SURNAME, so all eight of those tags were invisible to it, and
> **two answers given on 14 Sep were short because of it** — two members, on three dates between
> them.
>
> Each was resolved to a member by where the tags sit, not by the text: one first name recurs on
> five Sundays, three of which sit directly beside that member's leave blocks, while the only other
> roster member sharing its initial is tagged **by surname** elsewhere; the other two sit in the
> SAME SLOT COLUMN as the bookings either side of them.
>
> **⚠️ A SHORT SURNAME SUBSTRING-MATCHES PLACE NAMES** [14 Sep 2026]. Sweeping the workbook for one
> four-letter surname reported hits on `South Bucks Totals` and `South Bucks Calendar`, which looked
> like that member working at a second location — a significant finding if true. It is
> **"Beaconsfield & Seer Green"**. Checked before reporting; it would have been a confident,
> completely wrong claim. **Confirm any cross-sheet hit by reading the actual cell**, and remember
> the workbook holds every Chiltern location, not just Marylebone.
>
> **The slot column is the identifier, not the text.** That is the technique to use when a tag
> cannot be read: a leave block holds ONE slot letter for its whole run, so the Sunday cell in that
> same column belongs to whoever holds the days either side. It resolved all three here.
>
> **QUALIFIED: it is evidence, not proof** [measured on the 6 Nov copy, 14 Nov 2026]. Test it
> against every Sunday tag whose text CAN be read:
>
> - When the **same person holds the slot on both sides**, they are the person the tag names
>   **20 times in 21**.
> - When somebody holds it on **one side only**, it is them only **51 times in 83**, not much better
>   than a guess.
>
> So the slot column can support a reading, but it cannot make one alone. Why a one-sided slot
> misleads so often is [unknown].
>
> **And it misled on a real tag** [owner, 29 Nov 2026]: the five-Sunday first-name tag has a different
> member's leave beside two of its Sundays, one side each, and the owner named somebody else. A
> one-sided neighbour is a suggestion, never an answer.
> `scripts/make-leave-file.mjs` places a tag by its text or by an answer, and offers the slot column
> as evidence in the question it asks. **Never file a tag under somebody on the slot column alone.**
>
> Two more spellings that break an exact match: the in-sheet double spelling above, and one cell
> that reads **`N/A <I> <Surname> NA`** with the state repeated. **And the order can turn round**
> [measured, 30 Nov 2026]: on the 27 Nov copy one member's November tags read **`<I> <Surname> N/A`**,
> the state LAST, while their earlier tags put it first. **Match loosely, then confirm by
> slot column.**
>
> **Still the same eight in the 6 Nov file** [measured, 14 Nov 2026]: the same three first names,
> and the slot column gives the same three members. **Run the method; do not ask the owner who they
> are.** This section says how they were resolved but, rightly, not who they are, and a session
> reading it nearly put the question to the owner again. The name on five Sundays has three in the
> same column as that member's leave beside them; the other two stand alone.
>
> ## ⚠️ A REVERSED TAG READS AS A BOOKING — measured, by catching a scan out
>
> [14 Sep 2026] One member's Sunday cell reads **`<I> <Surname> N/A`**, name before state. A scan
> that tells a tag from a booking by testing `startswith("N/A")` — which is what this file's own
> examples encourage — files it as a **booked day**, and the answer gains a day the member never
> took, **on a Sunday**, the one day that cannot hold annual leave. It happened in this session.
>
> A second member's tag has the same shape (recorded below). **Test for the state ANYWHERE in the
> cell, not at the start** — and cross-check the count against the row's `COUNTIF`, which looks for
> the exact `Surname . I` string and is therefore immune: it counted correctly while the scan
> reported one day too many.
>
> **And a cell can hold whitespace that is neither empty nor a value** — another slot on that same
> row contains twenty spaces. `is None` does not catch it; strip before testing.

**Initials that disagree** — first name vs known-as, or an error: **three rows** carry a different
initial from the app's with the same surname [measured].

> **Rows 9/18 (CEA) and row 50 (CES) are owner-confirmed the same person as the app's member with that
> surname [29 Nov 2026]**, initial-only mismatches both. **A fourth, owner-confirmed the same person [29 Nov 2026]:** the Dispatcher at row 71 of the file saved
> 27 Nov 2026 (§8 defect 10's typed-Used row). The workbook uses the name the member goes by, the app the legal first
> name. Two of the four are now confirmed, both the same way, so treat an initial-only mismatch as the
> same person to CONFIRM with the owner, never as two people and never as a match made silently.

> **One of the three is the SAME PERSON — owner-confirmed, 14 Sep 2026.** Only the INITIAL
> disagrees. A known-as/legal-first-name difference is therefore the likeliest reading for the
> other two rows as well, rather than an error.
>
> **The owner's explanation is deliberately not written here.** It is personal, and a document the
> Pages mirror serves at HTTP 200 is no place for it. The per-person evidence went from this section
> for the same reason: it was for an identity question that is now answered, and it was never the
> point.

**Management accounts are absent from the workbook, correctly** — they hold no roster line, so they
have no quota slots. Do not read their absence as a gap.

**The free-text Sunday tags are not a name source.** They are typed by hand and drift wildly —
first-name-only forms, nicknames, and misspellings all appear. Use them to *locate* a Sunday inside
a block, never to identify a person. **The WORD ORDER varies too** [measured, 14 Sep 2026]: two
tags read `<I> <Surname> N/A`, where every other tag puts `N/A` first. A mechanical scan must not
assume the `N/A <name>` shape — match the surname anywhere in the cell.

---

## 8 · Known defects in the workbook itself

Every one of these is silent, and every one has been seen. [measured]

1. **Duplicate person rows — THREE pairs, now enumerated** [measured, 14 Sep 2026]:

   | Rows | The two rows say |
   |---|---|
   | 6, 56 | **CEA** c/f 2, allow 32, E 2, used **0**, rem 32 ·· **CES** allow 34, E 3, used **24**, rem 7 |
   | 9, 18 | identical (0 used, 32 rem) |
   | 10, 19 | differ by exactly the over-quota day — E 1 / rem 3 ·· E blank / rem 4 |

   Rows 6 and 56 are the cross-grade pair, and the CEA row's over-quota dates (`02/01`, `03/01`) are
   the first half of the CES row's (`02/01 03/01`, `27/08`) — it reads as an abandoned row later
   re-created under the right grade. It is also the row carrying the sheet's only live
   carry-forward (defect 6), so it cannot simply be ignored.

   The consequence is that **the two rows report a different Remaining for the same person**, and
   a reader who finds one has no signal that the other exists (a CES listed once as CEA with zero
   days, evidently stale). **Always check whether a name appears more than once before quoting a
   figure.**

   **The other two pairs look pasted rather than mistyped** [measured, 14 Sep 2026]. Rows 9 and 18
   are both 32/0/32, so harmless today and easy to miss. What makes the shape worth recording is
   that **both pairs are the same two people, consecutive, in both places**: rows 9–10 and rows
   18–19 hold the same two names in the same order. Two independent typos would not land in the
   same order twice. Treat a duplicate as a sign that a BLOCK was copied, and check the rows either
   side of it rather than the one name you were asked about.

   **AND IT SPANS SHEETS** [measured, 14 Sep 2026]. The rows-9-and-18 person is duplicated on
   `Marylebone Block` too, at rows 10 and 19 — the same relative positions, offset by that sheet's
   extra header. So the duplication is structural to the workbook rather than a slip on one tab,
   which is the strongest reason yet to check neighbours rather than the single name asked about.

   **The over-quota pair** [measured, 14 Sep 2026] is **row 10 and row 19**. Both are CEA, both
   allowance 32, and both count the same 28 grid days through an identical `COUNTIF`. Row 10
   carries column E = 1 with the comment `24/02` and reports **3 remaining**; row 19 has an empty
   column E and reports **4**. **Row 10 is the correct one** — row 19 is the same person missing
   their over-quota day, so it overstates the balance by exactly one. Neither row is marked, and
   nothing in the sheet says which is live. A reader going top-down lands on the right one by luck;
   a search lands on whichever matches first.
2. **Two rows read MINUS ONE.** [measured, 14 Sep 2026] Two rows both show 33 days used against a
   32 allowance, so Remaining reads `-1`. The formula is behaving — `F-(G+E)` is not clamped, and
   the app's own `alPosition` deliberately reports a negative rather than clamping too — but it means
   the grid holds a day more than the allowance. Not investigated; it may be a genuine over-booking
   the clerks allowed, a name in one cell too many, or the Employee of the Month day (§9).
   **FIVE by the file saved 27 Nov 2026** [measured, 29 Nov 2026]: rows 10, 12, 22, 24 and 27. Two are
   the 33-against-32 rows above; the other three reach −1 through one column-E day on a full grid
   (one of them a joiner whose allowance is pro-rated in column D). §10 question 10 still governs how
   any of them is described.
3. **A person in the workbook who is not on the app roster**, with real 2026 bookings and a
   matching name on the 2021 sheet. See §10 — a leaver (owner, 14 Nov 2026). [Re-measured 14 Nov
   2026: five CES grid days in one June week, with a Sunday tag beside them. **Corrected the same
   day:** this first said there was no 2026 totals row. There is one: **row 48, relabelled
   `Vacancy`** in column B. Its COUNTIF still names the leaver, so the sheet counts all five days.
   See defect 12.]
4. **An off-by-one COUNTIF range.** Two rows count `G2:H367` where their neighbours count
   `G2:H368`. Harmless today — the excluded row is 2 Jan 2027 and is `Closed` — but it is the sort
   of thing that becomes wrong when the sheet is extended.
5. **The over-quota column is hand-typed.** It cannot be derived, checked or recomputed from
   anything else in the file. If the comment is missing, the date is gone.

   **MEASURED, and it has happened once** [14 Sep 2026]: row 51 (CES) has **E = 2 and no comment
   at all**. Verified the careful way rather than off the library — this sheet's threaded comments
   live in ONE file (`threadedComment15.xml`, resolved through the worksheet rels per §6), and it
   carries E50, E52, E55 and E56 but nothing on E51. **That member's answer can be complete on the
   total and cannot be complete on the days.** Only the clerks can recover them. Every other
   non-empty column E in the sheet does carry its dates.

   **TWICE by the file last saved on 6 Nov 2026** [measured, 14 Nov 2026]: row 57 (CES) is now the
   same — E = 2, and nothing on either route, threaded or legacy. Both rows' totals stand and both
   rows' days are unknown.

   **The file saved 27 Nov 2026 moves it** [measured, 29 Nov 2026]: row 57 no longer appears (its E
   now carries its dates, or is gone), and **row 31 (BLCEA) is new — E = 3 with no comment**. Row 51
   is unchanged. The set of rows in this state is not stable between files, so re-sweep every time.
6. **Carry-forward is used on EXACTLY ONE live row — and finding it exposed a worse bug.**
   [corrected TWICE on 14 Sep 2026] Row 6 carries **c/f = 2**; every other row on
   `New Marylebone Totals` is blank. Twelve more c/f values, up to 13 days, sit on the **2021**
   sheet (defect 8).

   **The two wrong versions of this line are worth keeping, because the second was a code bug.**
   It first said "barely used, one row, and it looks stale". It was then "corrected" to "empty for
   every one of its 47 rows" — which was wrong, and wrong because **the check keyed a dictionary
   by member NAME**. Row 6's person appears twice (rows 6 and 56), so row 56 silently overwrote row 6
   and took its carry-forward with it. The same bug undercounted the sheet: it has **50** named
   rows, not 47.

   > **NEVER KEY ANYTHING BY MEMBER NAME IN THIS WORKBOOK.** Three names are duplicated (defect 1),
   > so a name-keyed dict, set or lookup drops rows silently and the total still looks plausible.
   > Key by ROW.

   §9's question stands and is sharper than either version made it look: the depot has tracked
   carry-forward historically, the current register has all but stopped, and **the app has no
   concept of it at all**.
7. **An over-quota comment with no value beside it.** [measured, 14 Sep 2026] Row 17 carries the
   comment `10/04` on E17, but **E17 itself is empty**. Excel reads the blank as zero, so
   `=F17-(G17+E17)` computes 32 − (32 + 0) = **0 remaining** and nothing errors — where the comment
   implies 33 days against 32, i.e. **−1**. The row therefore hides that this person is already over
   their entitlement. It is the mirror of defect 5: there the date is lost and the deduction stands;
   here the date survives and the deduction is missing. **Read the comment even when the cell is
   blank** — a blank E is not evidence of no over-quota day.

   **CONFIRMED, not merely suspected** [measured, 14 Sep 2026]: **Fri 10 Apr 2026 is a real
   over-quota day.** It is a working day on that member's roster, it sits in the middle of a
   week-long absence, and that Friday's four CEA slots are full — exactly like the other over-quota
   dates. **E17 should read 1**, and the true position is 33 days against 32.

   **Row 17 is the worst case this file has: THREE systems, THREE answers, none of them right
   together.**

   | Source | Says | Why |
   |---|---|---|
   | the workbook's formula | **0** | `=F17-(G17+E17)` with E17 blank |
   | the comment | **−1** | 33 days used against 32 |
   | the app | **2** | it counts 30, refusing two rest-day bookings (§10, question 11) |

   **And the spelling scare was checked and is clear.** That row's surname appears in two
   spellings in this workbook, which would break `COUNTIF` silently if it reached the grid — **all
   of its grid cells use the spelling in column B**; only a free-text Sunday tag uses the other. The
   formula is not dropping days. Worth re-checking if anybody edits the grid, because nothing would
   say so.
8. **THERE ARE TWO MARYLEBONE REGISTERS IN THIS FILE, AND THE STALE ONE IS FROM 2021.**
   [measured, 14 Sep 2026] `Marylebone Totals` / `Marylebone Calendar` / `Marylebone Block` are a
   **2021** register — the calendar's dates run 1 Jan 2021 to 1 Jan 2022 — left in the workbook
   beside the live `New Marylebone *` sheets. A name search therefore returns **two totals rows for
   one person**, and nothing on the row says which year it is:

   | One member | Used | Remaining |
   |---|---|---|
   | `New Marylebone Totals` (2026) | 23 | 9 |
   | `Marylebone Totals` (2021) | **0** | **32** |

   **The stale row is entirely plausible** — same `Surname . I` format, same 32 allowance, `MYB CSA`
   beside it — so there is no tell except the sheet name. Its header differs slightly
   (`AL over allocation`, not `AL over depot quota`; it also has `Location` and `Role` columns), and
   it carries ten `Unused . 1`…`Unused . 10` placeholder rows. Only **20 of 51 names** appear on
   both sheets, which is why this stayed hidden: most people asked about in Sep 2026 had not joined
   in 2021.

   **Always name the sheet.** Every figure in this document is from `New Marylebone Totals` and
   `New Marylebone Calendar`; a script that iterates `wb.worksheets` looking for a surname will find
   the 2021 one too, and §6 already warns about exactly this class of error for the threaded
   comments.
9. **A name spelt two ways IN THE GRID, so the row's own count misses days** [measured, 8 Nov
   2026]. §7 records a second spelling in a free-text Sunday tag, which costs nothing. In the
   Dispatcher block one surname appears **22 times in one spelling and 9 times in another** — the 9
   are one continuous block — and the totals row's `COUNTIF` matches the first spelling only. **Nine
   booked days are uncounted**, and the row reads as exactly at its allowance. Before trusting any
   row's Used figure, count the grade block for the surname LOOSELY and compare.
   **Count them** [owner, 14 Nov 2026]: a misspelt name in the grid is still that person's leave.
   The row's Remaining is short by exactly those days, so an answer counts them and gives the
   figure the sheet shows beside it. The Sunday tags either side of that block were spelt
   correctly, which is how you know whose days they are.
10. **A person with grid bookings and no totals row** [measured, 8 Nov 2026]. One Dispatcher has 22
   days in the Dispatcher block and **no row on `New Marylebone Totals` at all**, so nothing counts
   them and no Remaining exists anywhere in the file. The app has the member.
   **Still true on the file saved 27 Nov 2026** [measured, 29 Nov 2026]: 22 days, no row, and the
   leave script imports them as `no-totals-row`. With no row there is nowhere for their over-quota
   leave either, so a Save never removes such a person's app-only leave (`no-totals`, `al-leave-compare.js`).

   **And a DIFFERENT Dispatcher row has its Used TYPED, not counted** [measured, 29 Nov 2026]: row 71's
   column G holds the number 24 (the row's allowance) instead of a COUNTIF, so Remaining reads 0
   whatever the grid holds; the grid has 21 days under that row's spelling, so a counted Used leaves 3.
   It looks exactly like a counted Used in the values view, and only the FORMULA shows it. **Owner's
   ruling [3 Dec 2026]: count it from the grid.** The script asks it (`typed-used`, §6). **First written up as the no-row Dispatcher
   having gained a row: two people.** Match a row to a defect by its criterion and days.
11. **A column-E value its comment does not account for** [measured, 8 Nov 2026]. One Dispatcher
   row (67) has E = 5 and a comment naming a single date. Four of the five days are unexplained —
   §0 step 3 applies, and it is a question for the clerks, not a rounding error.
12. **A leaver's totals row is relabelled `Vacancy`, and still counts them** [measured, 14 Nov 2026;
   corrected the same day]. One CEA leaver (the app has them `hidden`) has three grid days in
   February: one block, with its Sunday tagged. **Their totals row is row 16.** Column B reads
   `Vacancy`, but its COUNTIF still names the leaver, so the sheet counts the three days (Used 3).
   Defect 3's leaver is the same at row 48.

   This entry first said "no 2026 totals row", because the first reading looked for the name in
   column B. **Read the COUNTIF's criterion, never column B: the criterion is what the row counts.**
   A sweep of column B also mistakes both leavers for defect 10's case, which is genuinely different:
   that person has no row at all, so no criterion names them. That case is still true on the 6 Nov
   copy (22 days).

   **A third `Vacancy` row, row 25 (CEA), counts nothing.** Its criterion has been overtyped with
   what reads as part of a formula, so it matches no cell. Used is 0, and the allowance (24) belongs
   to nobody. Harmless today, but a row that counts nothing looks exactly like a person who has
   booked nothing. The script leaves it out, with a note.
13. **One person in two slots of the same block on the same date** [measured, 29 Nov 2026, file saved
   27 Nov]. Fri 4 Dec 2026 holds one CES member's name in BOTH CES slots (G and H). `COUNTIF` counts
   each cell, so that row's Used counts one day twice and its Remaining is one day low. The script
   asks it (`double-slot`, §6). Sweep every block for a name repeated on one row
   before trusting a Used figure.
   **Owner's ruling [29 Nov 2026]: the second slot should read `Available`** — one day of leave, not
   two, and nobody else's day missing. The sheet still counts two until the clerks correct it.


---

## 9 · Where the app and the workbook legitimately disagree

The app counts AL from **Firestore overrides**; the workbook counts from **quota slots plus a
hand-typed column**. They are measuring different things, so equality is not the test — *explained*
difference is.

| Difference | Direction | Why |
|---|---|---|
| **Over-quota days** | app shows **more** remaining | The day is real leave but exists only in column E. The app cannot know about it unless somebody records it in Change a Shift. |
| **Sundays inside a block** | agree (both exclude) | Both refuse leave on an uncontracted day. |
| **Carry-forward** | app shows **less** entitlement | `getALEntitlement` has no c/f input. **This stops being theoretical in January 2027, and the row that will do it is already visible** [owner-confirmed, 14 Sep 2026]: one row has an untouched full allowance that is expected to carry over, so column C on its 2027 row is the c/f value this has been waiting for — at which point the app will state an entitlement lower than the workbook's for as long as the carry-over lasts. Worth deciding BEFORE it appears rather than discovering it as a discrepancy. **CONFIRMED IN USE [owner, 3 Nov 2026]:** some members are being allowed to take a few 2026 days in early January 2027. The owner's direction for the app is **per DAY, not per year**: from 1 January a leave day counts against the new year by default, and until 31 January an admin can charge a January day to the previous year's allowance instead. That is the opposite bookkeeping to this workbook's c/f column, which ADDS the carried days to the new year's allowance and counts the January days in the new year's grid — so once it is built the two will book the carried days to different years. The app counts them as 2026 days used; the workbook leaves them as 2026 remaining, carries them as c/f, and counts them as 2027 days used against a 2027 allowance raised by the same c/f. **2027's REMAINING agrees; 2026's differs by exactly the carried days** — an explained difference, not a disagreement. **BUILT at v25.18, switched ON at v25.19** (3 Nov 2026, once the rules accepting the field were live): a January leave day may carry `leaveYear: <year − 1>` (docs/DATA_MODEL.md), set from the Admin AL card's "Which year's allowance" panel. The owner's final answers (3 Nov 2026) widened the direction above in two places: a member may move their OWN days, and a manager or the admin anyone's; and a moved day stays correctable after January — there is no lock on 31 January. The one limit is **no more than the previous year has left**. So when reconciling 2026 against this workbook from January 2027 on, expect the app's 2026 used to exceed the sheet's by the moved days, and its 2027 used to fall short by the same days. |
| **Pro-rated joining year** | should agree | The workbook's allowance for a joiner — column D, or D less the undated part of column E where the clerks pro-rate there (§5) — should equal the app's `proRatedAL[2026]`. Check it — this is the cheapest real check in the whole reconciliation. |
| **Dispatcher lieu days** | **agree** | **The app follows the sheet's figure** [owner, 29 Nov 2026]: a Dispatcher's allowance is 22 (or the joining year's `proRatedAL`) plus the days in lieu the clerks credit, transcribed onto the member's row as `lieuDays: { <year>: n }` (`al-contract.js`). The sheet's figure includes them (§10 question 4): on the copy of 27 Nov 2026 three Dispatcher rows read 24 — 22 and 2 days in lieu — and the rest 22. Until then the app counted one day for each bank holiday the pattern or a record had a Dispatcher at work, which put most rows above the sheet. A new figure on the sheet comes in through the leave sheet uploader, whose Save stores it (`alAllowances`, owner 30 Nov 2026); a hand edit of `lieuDays` is only the fallback, and nothing in a day's record moves either (MAINTENANCE_CALENDAR.md → "Each new leave workbook"). **Transcribe the clerks' count less a worked 26 December**, which the app adds itself (row below); a substitute bank holiday such as Mon 28 Dec 2026 stays in. |
| **A SWAPPED working day booked off** | app shows **more** remaining | **The commonest real cause, ANSWERED BY THE OWNER 14 Sep 2026** — see below. |
| **Employee of the Month** | **BOTH may show less entitlement** | **One extra AL day per award** [owner, 14 Sep 2026]. Neither system holds it: the workbook's allowance column reads a flat 32 for every CEA, and the app takes the sheet's figure (`alAllowances`, 30 Nov 2026), so it holds an award only if the sheet's allowance does. **PARKED at the owner's request** — see below. |
| **Leavers** | app may show a stale row | A leaver is `hidden` in the app but keeps their workbook row and figures. |
| **A grade change, and a move into management** | app may show **no figures at all** | The sheet keeps a member in their old grade's row and block until the clerks move them; the app's `role` is the grade NOW, with `roleHistory` for the past, and the allowance agrees while both carry the same figure [measured, 14 Nov 2026]. Since 16 Nov 2026 the app judges each year by the grade held on 31 December, or, where that is Management, the most recent graded post held during the year (`allowanceRole`, `al-contract.js` — owner: "role at the time"). So **a member who becomes a MANAGER keeps the figure of the year they moved in**, but has none for any later year (Management has no entitlement, `null`) and is off every staff list, while the sheet may still hold them. For those later years check the sheet only, and say so rather than reporting a mismatch. |
| **Christmas Day and Boxing Day** | agree on the counts | The workbook marks both days `Closed` in every block, so neither is ever counted (§4). **The owner's rule [5 Nov 2026]:** anyone due at work on either day by their pattern — a named shift, never a Sunday — is on leave that costs them nothing, and from Christmas 2026 the app SHOWS it as annual leave and lists it in the member's leave records, marked as not counted. **Built at v25.37** (`christmas-leave.js`): derived from the pattern and never stored, so the counts are untouched and the two systems agree on the figures — the app only displays what the workbook's `Closed` already implies. **A SPARE day there is not due at work** [owner, 19 Nov 2026: the two days "cannot be spare days even if they fall in a usually spare week"]: it was counted as due until then, and is now a rest day. Leave somebody records on either day is not counted either. The published Christmas-week roster shows nothing for Christmas Day [owner, 5 Nov 2026], so no roster import will sit over it. |
| **A Boxing Day WORKED by somebody due to work it** | check | **The owner's rule [5 Nov 2026]:** they earn **one annual-leave day in lieu**, added to their allowance. Somebody who works Boxing Day from a rest day earns none; it is overtime. **The app adds it to the NEXT year's allowance** [owner, 15 Nov 2026], because the roster clerk says the day in lieu is valid for one year, every year: a Boxing Day worked in 2026 is a day in the 2027 allowance, to take at any time in 2027 — **unless leave from 27 December that the Boxing Day's own year cannot cover uses it there** [owner, 25 Nov 2026; `boxingDayLieuYear`], so a full year's 31 December can still be taken. Then it is in the Boxing Day's own year's figure and not the next. Until then the app added it to the Boxing Day's own year [owner, 5 Nov 2026], which left it five days. A Dispatcher earns it exactly as a CEA or a CES does [owner, 29 Nov 2026] — until then the app's own bank-holiday count took a Boxing Day that is a bank holiday (next in 2028) in its own year; that count is gone, so a `lieuDays` figure must leave the day out — built at v25.37 (`boxingDayLieuDays`, read through `entitlementFor`; the year is `allowanceForBoxingDay`). Whether the workbook's allowance column carries the lieu day, and on the next year's row as the clerk's rule implies, is still **[unknown]** (§10, question 13); the sheet does carry a Dispatcher's bank-holiday lieu days (question 4, answered 29 Nov 2026). If the sheet puts it on the Boxing Day's own row instead, the two will differ by a day across the New Year and agree over the two years together. Note that 26 Dec is not always the bank holiday: in 2026 it is a Saturday and the holiday moves to Monday 28 Dec, which stays an ordinary bank holiday. |
| **A Spare week off** | **check** | **The owner's rule [21 Nov 2026]:** a whole Spare week off costs **4 days**, not the 6 the app used to charge for Monday to Saturday. Each day costs one, and a week stops costing at four ("1 a day, at most 4"); **the cap follows the week as rostered [owner, 22 Nov 2026]**, so days a roster upload has since given named shifts count towards the four like the rest (before that they were charged as shifts, so a partly assigned week cost 5 or 6). The app applies it from v26.43 (`pastSpareWeekCap`, `al-entitlement.js`), and from v26.44 to **CEA and CES only** [owner, 21 Nov 2026] — a Dispatcher's Spare days cost one each. A day past the week's four is the comparison's own state, `spare-week`: explained, not one that needs a look. How the clerks book one in the grid — four named slots, or six with a correction in column E — is **[unknown]**: question 17. |

### Employee of the Month — one extra day, held nowhere [owner, 14 Sep 2026] — **PARKED**

> **Do not act on this section.** The owner raised it and said explicitly: *"We will revisit that
> thought another day."* It is recorded so the next session starts from the fact rather than
> rediscovering it, not because anything is waiting to be built.

**The fact:** the Employee of the Month gets **one extra day of annual leave**.

**Why it matters more than it sounds.** It changes what a NEGATIVE remaining means. Two rows
currently read −1 (§8 defect 2), and a third would if its column E were filled (row 17, defect 7) —
and this file has been treating that as an overdraw, an error, or an unrecorded carry-forward.
**A person with one award has an entitlement of 33, so taking 33 days is exactly correct and the −1
is an artefact of an allowance column that cannot express it.** That is a completely different
conclusion from "this person has taken more leave than they are owed", and it is the kind of thing
that should never be guessed at in front of a member.

**Neither system can hold it today:**

- The workbook's **AL allowance** column is a flat 32 for every CEA row measured.
- The app's `getALEntitlement` returns the grade figure (32 CEA, 34 on a bilingual contract) unless the
  clerks' sheet figure is stored (`alAllowances`, 30 Nov 2026), which replaces it — so the app holds an award
  only if the sheet's allowance does; `entitlementFor` adds only the Boxing Day lieu day on top, which is earned, not awarded.

**It is the same SHAPE as carry-forward** (the row above), and the two should be thought about
together when this is picked up: both are real, owner-known adjustments to an individual's
entitlement that neither the sheet nor the app has anywhere to put. Up to twelve awards a year
across the depot is not a rounding error.

**What would need deciding, when it IS revisited:** whether the award is recorded per member and
per year, whether it carries the CEA/CES/Dispatcher base or sits on top of it, and whether the
workbook or the app is the system of record — because if the allowance column starts reading 33 for
some people, every reconciliation in this document has to read it rather than assume the grade
default.

### A rest-day AL booking is usually a SWAP, and the app can hold it

**The case.** One member has three grid days that are REST DAYS on their base roster. **A CHECK RUN
WITHOUT THE OVERRIDE MAP SAID THE APP WOULD READ 6 REMAINING AGAINST THE WORKBOOK'S 3. THAT WAS
WRONG — the app reads 4**, because all three days already carry the swap underneath them and
already count. `consumesEntitlement(member, date, ovByDate)` says so in its own signature: *"Omit
[ovByDate] only where there genuinely are none to hand — without it a swapped-in day reads as a rest
day."* Passing `null` manufactures the very discrepancy this section is about, so **never diagnose a
rest-day difference without the map**. The owner's answer: the member moved their shift days
around, hence those three days as AL, which would otherwise be on rest days. The workbook is right.
They swapped their working days and then booked the swapped-in day off, which is real leave on a
day their base roster calls rest.

**The app already models this exactly** — `override-utils.js` carries the owner's own confirmation
from 26 Aug 2026 (VAL-AL-001): *annual leave reaches a rest day ONLY where a member has swapped
working days and then books the swapped-in day off, which is `shift`.* An `annual_leave` doc carries
`replacedType`, the only surviving record of what it covered, and a `replacedType` of `shift` makes
the day count. **So where the swap was never recorded, this is a DATA gap, not a defect**: there is
nothing under the AL to say the day was contracted.

**Those three dates needed no fixing** — the swap was already recorded under them. The recipe below
is for a swap that was never recorded at all.

**Fixing such a date is ONE re-save of the AL** [v23.75]. Book the AL over the date again: nothing
on the day says the member was contracted, so the booking ASKS the swap question for it
(`swapDecisionDates` in `al-swapped-days.js`). Answer **Swapped**, and the write stamps
`replacedType: 'shift'` (`replacedTypeForSwap`), which makes the day count:

| State | `replacedType` | Counts? |
|---|---|---|
| AL alone, on a rest-day base (what is on record now) | `null` | **no** |
| …the AL re-saved, answering **Swapped** | `'shift'` | **yes** ✓ |

Answering "No — rest day, nothing recorded" writes nothing and leaves the day as it was. (Before v23.75: nothing
asked, so it took two writes in order — the swapped-in SHIFT first, then the AL again over it, which
carried `replacedType: 'shift'` forward. Recording only the AL again changed nothing.)

**WHAT THE ONE-DAY GAP ACTUALLY WAS** [measured, 14 Sep 2026, from the app's own recorded-dates
card]. The app holds **28** days for that member and reads **4 remaining**; the workbook holds 28
grid days **plus one over-quota day** and reads **3**. The whole difference is the over-quota day —
§0's rule, landing exactly where §0 says it will: invisible in the grid, present only in column E,
and absent from the app because nobody recorded it. Recording AL on that date (a working day for
them) takes the app to 29 used and 3 remaining, and the two systems agree.

**AND A DIFFERENCE THAT CANCELS ITSELF OUT, WHICH IS WORSE.** Rendering the workbook's 28 dates
through the card's own merger does NOT reproduce the app's May: the workbook gives `Fri 1 May` +
`Mon 4 – Thu 14 May`, the app shows one `Fri 1 – Wed 13 May, 9 DAYS`. The only date set that
reproduces the app's card exactly has **Sat 2 May and no Thu 14 May** — so the app holds 2 May, the
workbook holds 14 May, both count 9 days in May, and **every total on both sides agrees while two
dates disagree**. Nothing flags it, in either system. This is the case §9's own reconciliation pass
was written for: **report the DATES, never a count** — a count cannot see this, and a count is what
everybody compares.

**And it generalises**: any member who swaps days and books the swapped-in day off is under-counted
by the app until the swap is recorded. That is worth knowing before reading any app-vs-workbook
difference as an error.

### The monthly reconciliation pass — suggested shape

1. Read `New Marylebone Totals` rows; flag duplicate names before anything else.
2. Map names to the app roster (§7); report anybody unmatched in either direction.
3. For each person: workbook allowance vs the app's, `entitlementFor` — `getALEntitlement` (the stored sheet
   figure, else grade, `proRatedAL`, `lieuDays`) plus any Boxing Day lieu day the year holds (§9; §10 q13).
   Allowance disagreements are worth chasing: they are wrong all year.
4. For each person: workbook grid days + column E vs the app's recorded AL days.
5. Report the **dates** that differ, never a count. A count cannot be acted on; a date can.

**Run the app's OWN figures over the sheet before comparing** [measured, 14 Nov 2026]. Build each
person's sheet days — grid and dated column E — as `annual_leave` overrides and call
`alPosition({ overrides, member, year, todayStr })` (`al-entitlement.js`). That is what the app
SHOULD show if it holds exactly those days, with every rule applied: rest days, Sundays, the start
date, Christmas, a Dispatcher's lieu days. Compare the app with THAT, not with the sheet, and what is
left is a recording difference, each one a date. On the 6 Nov file it moved twenty people's
expected figures away from the sheet's — eleven of them Dispatchers — every one for a reason the
app's rules give.
**`consumesEntitlement(member, date)` takes the date as an ISO string** — handed a `Date`, it reports
every day as uncounted, which reads as a catastrophic mismatch and is a calling mistake.

---

## 10 · Open questions for the owner

Answer any of these and strike it from this list rather than answering it again — and **ask them**
when the workbook is next uploaded, rather than waiting to be volunteered an answer. Several of
them change what a figure MEANS, so an unanswered one is not a tidiness problem.

1. ~~**The person in the workbook who is not on the app roster** (§8 defect 3).~~ **Answered [owner,
   14 Nov 2026]: somebody who has left** — nothing to add to the app.
2. **The initial mismatches** in §7 — one is now owner-confirmed as the same person; are the other
   two first name vs known-as, or workbook errors?
3. **Duplicate rows** — is one of each pair authoritative, or is that just untidiness to be ignored?
4. ~~**Dispatcher allowance** — does the workbook figure already include lieu days for bank holidays
   worked, or is it the base only?~~ **Answered [owner, 29 Nov 2026]: it includes them** — the clerks
   credit the lieu days ("The additional days are the lieu days on the dispatcher allowance"), so three
   Dispatcher rows at 24 are 22 + 2. The app now takes the clerks' figure (`alAllowances`; `lieuDays` the fallback) rather than its own (§9).
5. ~~**Carry-forward**~~ **Answered [owner, 3 and 15 Nov 2026]:** the app models it per day (§9, the
   carry-forward row); a January 2026 day can come out of 2025's allowance until 31 December 2026. On the
   2026 sheet such a day reads `carried` while column C covers it, `other-year` beyond (`al-leave-compare.js`).
6. **`Marylebone Block`** — what is the Week 1–4 grid for?
7. **Column E** — is "granted when the quota was full" the right description, and is the
   pre-June lump a separate, deliberate use of the same column?
8. **Who owns the file** — is the copy uploaded here always current, and does anybody edit it
   besides the roster clerks?
9. **Row 17's E17 should read 1** — §8 defect 7 is now confirmed (the `10/04` comment names a real
   over-quota day), so the cell is simply missing its value and the row understates by one. Is that
   a correction for the clerks to make in the workbook? Until it is made, that row's Remaining reads
   0 where the true figure is −1.
10. **Is anybody tracking the rows at −1?** Two read −1 (§8 defect 2) and row 17 would with its
   column E filled — each reads as having taken more than their entitlement. **A LIKELY
   EXPLANATION ARRIVED 14 Sep 2026 and is PARKED:** Employee of the Month earns one extra day,
   which no allowance column can express, so a person with an award is entitled to 33 and the −1 is
   an artefact rather than an overdraw (§9). Do not describe any of these three as over their
   entitlement until it is settled.
11. **Row 17's two mid-May dates** are rest days on that member's rotating pattern, so the app
   refuses them while the workbook counts them. Swapped working days (the §9 swap case), or did the
   published roster that week differ from the pattern? **The workbook CANNOT answer this**
   [measured, 14 Sep 2026]: both cells hold the member's plain `Surname . I` in the same slot as the
   days before them, same fill, no comment, no marker — the tail of one continuous run. **The sheet
   has no concept of a rest day**; it allocates quota slots, and a slot is a slot. So nothing in it
   looks wrong, and the evidence has to come from the published roster for that week or from the
   member. **The two answers are materially different:** a swap means the sheet is right and they
   really are at 33 of 32; genuine rest days mean the clerks deducted two days that cost nothing and
   they are at 31, with a day in hand rather than an overdraw. **Worth asking of the other −1 rows
   too** — the same mechanism could explain any of them.

12. **A `BLCEA` row for a member the app has on the main rotation** (§3, 1 Oct 2026). Is that
   member on a bilingual line now, making the app's `rosterType` stale, or is the workbook's role
   column out of date? It changes no leave figure — both say 32 — but it is the line the app
   computes every shift from.

13. **The Boxing Day lieu day** (§9, 5 Nov 2026) — when somebody due to work Boxing Day works it,
   does the clerks' allowance column add the extra day, and on which year's row: the year of the
   Boxing Day, or the next? **Half answered [15 Nov 2026]:** the roster clerk says the day in lieu
   is valid for one year, every year, and the owner chose the next year's allowance, so the app now
   adds it there (it was the Boxing Day's own year from 5 Nov) — or in the Boxing Day's own year when leave
   after it that December needs it (25 Nov 2026). What remains is whether the sheet's
   allowance column carries the day at all, and on the next year's row: the first one to check is
   2027's, for Boxing Day 2026.

14. ~~**Dispatcher starters on one side only**~~ **Answered [owner, 8 Nov 2026]:** trainees with no
   roster line are on the sheet and not the app, and an app starter can precede the sheet. **The two
   systems can each hold a starter the other does not, for a while.** Ask; never pair a starter row
   with an app member because the dates are close.
15. **Do the clerks know about §8 defects 9–11?** A misspelt block of nine days, a person with no
   totals row, and an unexplained column-E value each make that person's Remaining wrong, silently.

*(Superseded: question 4 answered 29 Nov 2026.)*

Toward question 4 [measured, 8 Nov 2026]: three of the eleven Dispatcher rows carry an allowance of
**24** and the rest **22** — consistent with lieu days being included for some, and not proof of it.

**And against the app** [measured, 14 Nov 2026]: the app's own figure (`entitlementFor`, run from the
pattern with no overrides) is HIGHER than the sheet's on every one of the ten Dispatcher rows it can
be compared on, by one to six days — the bank holidays each pattern works. If the sheet's figure is
the base alone, every Dispatcher's app balance reads that many days above the sheet all year, and a
reconciliation that does not expect it reports ten discrepancies that are this one question.

16. ~~**A CEA starter row with nobody on the app roster**~~ **Answered [owner, 14 Nov 2026]: a CEA in
   training** — question 14's case; the app carries a trainee once the owner asks (`/new-starter`).
17. **How does the grid record a Spare week off?** The owner's rule [21 Nov 2026] charges a whole
   Spare week as 4 days, and the app does from v26.43. If the clerks put the name in all six weekday
   slots, the sheet charges 6 and the two will disagree by 2 for that week; if they book four slots,
   they agree. Read a Spare week in the next file before assuming either.
   **Measured on the file saved 27 Nov 2026** [29 Nov 2026, against each member's PATTERN, not the
   published roster]: of 48 Spare weeks (Monday to Saturday all Spare) with any grid booking, **none
   books all six days**. Fifteen book four or more: **nine book exactly four** (Monday–Thursday, or a
   run of four) and **six book five, Monday to Friday**. So the clerks charge four or five, never six:
   the app's cap of four agrees with nine of those weeks and is one day below the sheet in six. Whether
   the five-day weeks are a rule the clerks apply (five, Monday to Friday) or weeks the published
   roster changed is the question that remains.

---

## 11 · If this ever becomes an uploader

**It is now built** (owner, 14 Nov 2026): **`docs/DECISIONS.md` → The annual leave uploader**. The Operations card
**Annual Leave sheet** checks a leave file made by `scripts/make-leave-file.mjs` against the app and
shows each person's differences and why. From v26.13 it can also **Save**: for each person the admin
confirms, one at a time, it adds the leave the app lacks and, since 29 Nov 2026, removes leave the app
holds that the sheet lacks where the sheet could have held it (the sheet is the highest authority;
`al-leave-compare.js` → "App-only leave"). It never writes a Sunday or Christmas, and never puts back
leave cancelled in the app since. Every Save is
recorded so it can be undone. The plan's answer to each condition below:

- **The identity join:** the name map is carried in the leave file, and a name that does not match
  is asked about, never guessed.
- **Column E:** read by §5's method, and a row it cannot read is refused by name.
- **What an import does:** adds missing leave, and removes leave the sheet lacks, person by person,
  for the people the admin confirms; a rest day on the sheet is asked about in Admin's own words, never assumed (`al-leave-plan.js`'s
  header).

The conditions as first written, kept because the plan is measured against them:

Not committed to, and deliberately not designed here. Three things would have to be true first, and
none of them is true today:

- **A stable identity join.** §7's exceptions are hand-knowledge. An importer that silently fails to
  match a name would under-report somebody's leave, which is exactly the class of silent error this
  repo treats as the dangerous one.
- **The over-quota column readable without a human.** Its dates are in free-text comments in two
  different formats (`24/12`, `19.08`, and a prose lump). A parser that cannot read one must refuse
  the row by name, never default it — the `validateBackup` / `parseDesignImport` posture.
- **A decision about what an import would DO.** Reconcile-and-report is a very different feature
  from write-overrides-into-Firestore, and only the first is obviously safe: the workbook is a quota
  allocation, and a day in it is not always a day the app should record.

Until then this is a session-time analysis, and this document is what makes that repeatable.

---

## 12 · What has been learnt, and when

**THE LOG LIVES OUTSIDE THIS REPOSITORY, in `docs/AL_WORKBOOK.local.md` (gitignored).**

It is the running record of every reconciliation pass, and in substance a personal-data file: dated
entries naming colleagues against their leave taken, days remaining and absence patterns. `docs/` is
served by the GitHub Pages mirror, so it cannot live in the tree — the same rule
`payroll-anonymity.test.mjs` holds for payslips: **keep the arithmetic, drop the attribution**, and
where the two cannot be separated, the file leaves the published tree.

**So this file names nobody**: every example is "a member" or a workbook ROW number, with only the
figures a rule needs, and no reason for any absence. The guard reads the workbook's spelling too
(`Surname . I`, any initial, the hyphen-shortened form) as well as the app's `I. Surname`.

**What it costs:** a fresh checkout starts without the accumulated reconciliation history; the owner
keeps the log outside the repository, and `.gitignore` stops it coming back. Earlier, named versions
are still in git HISTORY (`KNOWN_LIMITATIONS.md` → "Real payslip figures stay in git HISTORY");
whether to rewrite it is the owner's call.

**Keep writing to it.** `/al-workbook` still requires each session's learnings to be written back —
personal ones into the owner's log, never here. A learning that is GENERAL rather than personal
belongs above instead, where every reader gets it, and it goes in without a name.

| Date | General learning (no names) |
|---|---|
| 29 Nov 2026 | A Dispatcher's allowance on the sheet includes the days in lieu the clerks credit; the app now reads that figure (`lieuDays`) instead of counting bank holidays worked (§9, §10 question 4; owner). |
| 30 Nov 2026 | A Sunday tag can put the state last (`<I> <Surname> N/A`) as well as first (§7). |
| 3 Dec 2026 | Column E can count a dated day the grid also holds, so the sheet's Remaining is a day low (§5). On the 3 Dec copy, five of six rows with undated column-E days stand at exactly 0 remaining, and three of them carry no comment at all. Why is a question for the clerks (§10). |
| 3 Dec 2026 | A typed Used is counted from the grid (owner). A first-name tag's answer lives only in the leave file's `nameMap`, so a lost leave file means asking again: keep the leave file with the workbook. |
| 3 Dec 2026 | The script answers both rulings as questions and carries them in the leave file (version 2); it settles an early-January date by its comment's `dT` (§6). A lost leave file means asking the rulings again too. |
| 12 Dec 2026 | A `--previous` file older than version 2 carries no rulings: answer the re-asked two from the rulings. Column E can rise between copies with no dated days behind it (11 Dec copy: two rows, one with no comment); ask the clerks, never place them (§0, §10). |
