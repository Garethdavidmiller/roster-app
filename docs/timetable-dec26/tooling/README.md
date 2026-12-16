# December 2026 timetable — the Trains page's data

Generates `trains-data.js` (repository root), which the Trains page (`trains.html`) compares.

## Inputs — never committed

| Input | What | Where from |
|---|---|---|
| `met.pdf` | The previous timetable, Marylebone – Aylesbury via Amersham (table 1) | Chiltern Railways' public timetable PDF, valid until 12 December 2026 |
| `main.pdf` | The previous timetable, the main line — Oxford, Birmingham, Aylesbury via High Wycombe (table 2) | Chiltern Railways' public timetable PDF, valid until 12 December 2026 |
| `met-dec26.pdf` | December's table 1 | Chiltern Railways' public timetable PDF, valid 13 December 2026 – 15 May 2027 |
| `main-dec26.pdf` | December's table 2 | Chiltern Railways' public timetable PDF, valid 13 December 2026 – 15 May 2027 |
| `sx.xlsx` / `so.xlsx` / `su.xlsx` | FALLBACK ONLY — the roster office's December 2026 Marylebone simplifiers | the roster office |

The December PDFs are the "Full Timetable PDF" of each line on Chiltern's website. Each table states
its own validity, one line per kind of day: weekdays from Monday 14 December, Saturdays from
Saturday 19 December, Sundays from Sunday 13 December. None of them mentions Christmas; Chiltern's
timetable page does (see `FURTHER_CHANGES_UNTIL` below), and the page's Christmas note comes from
there, not from the books.

The `.gitignore` here refuses all of them. The spreadsheets hold lengths, platforms, unit diagrams
and empty-stock moves: internal detail the public repository must not carry. The generator drops
every one of those fields, so the committed module holds only what a passenger timetable prints.

## Run

`pdftotext` (poppler) is needed, and `openpyxl` for the simplifier fallback. From the repository
root, with the inputs in a scratch folder `$IN`:

```
python3 -I docs/timetable-dec26/tooling/pdfparse.py $IN/met.pdf        $IN/met-cols.json
python3 -I docs/timetable-dec26/tooling/pdfparse.py $IN/main.pdf       $IN/main-cols.json
python3 -I docs/timetable-dec26/tooling/assemble.py $IN/met-cols.json  $IN/main-cols.json $IN/now.json
python3 -I docs/timetable-dec26/tooling/pdfparse.py $IN/met-dec26.pdf  $IN/met-dec-cols.json
python3 -I docs/timetable-dec26/tooling/pdfparse.py $IN/main-dec26.pdf $IN/main-dec-cols.json
python3 -I docs/timetable-dec26/tooling/assemble.py $IN/met-dec-cols.json $IN/main-dec-cols.json $IN/dec.json
python3 -I docs/timetable-dec26/tooling/build.py    $IN/now.json $IN/dec.json trains-data.js
```

The same two scripts read both issues of the books unchanged. For the fallback, replace the
December lines with
`python3 -I docs/timetable-dec26/tooling/simplifier.py $IN/sx.xlsx $IN/so.xlsx $IN/su.xlsx $IN/dec.json`;
`build.py` tells the two outputs apart by their shape.

Then `node scripts/run-tests.mjs test/trains-change.test.mjs test/trains-stations.test.mjs`. The `trains-data.js` blocks
of the first hold the generated tables to facts checked by hand against the printed books — the departure
counts (rows, and a real Tuesday-to-Thursday), the 10:36 to Banbury running on to Birmingham, where
December's 10:36 stops, the weekday grid as the page draws it (`stoppingGrid`), the restricted stops
and the weekday versions. **If one of those moves, check the books before you change the test**: a
new issue of the books legitimately moves them, and a parser regression looks the same.

## What each step knows

- **`pdfparse.py`** reads the PDF's word positions. Every column position is derived from the
  `Operator` label of each block, because the two books are laid out at different offsets — a
  hard-coded position read the Met book and found nothing at all in the main-line one. Each column
  also records its block's **station rows in printed order** (`rows`): the one place the geography
  is written down — which branch follows which junction — and the source of `STATION_ORDER`.
- **`assemble.py`** joins a train continued across pages (`e` → `f`) to the ONE continuation that carries its
  time at the same station, and stops the build — naming the book, page and column — when there is none, more than
  one, one already joined to another train, one that adds no station after the join (review of v26.69: the train
  was published as ending there), or a continuation no train reaches (external review of v26.67: it took
  the first match, and only warned when there was none). `test/trains-assemble.test.mjs` runs it on synthetic books.
  It keeps Chiltern trains that
  start or end at Marylebone, and folds a train printed in both books into one — only when the two copies agree
  at every station both print; two columns at one time to one end that stop differently stop the build, naming
  both (external review of v26.79). The folded row calls at every station EITHER book prints, in time order
  (external review of v26.87: the main-line copy alone dropped a station only the Met book prints); two
  stations at one minute, or a union out of either book's printed order, stop the build. Every printed time must be a real time with a letter from the key, the
  Marylebone end included ('0861' and '0800z' stop the build). A Mondays-and-Fridays
  and a not-Mondays-and-Fridays copy of the same train at the same time are ONE row — but only when
  they stop alike: the 17:45 to Oxford calls at High Wycombe on Mondays and Fridays and at
  Beaconsfield on the other days, and merging them sent it to Beaconsfield every weekday. Copies that
  stop differently stay two rows, each with its days. It also keeps
  each train's **stops with times** (`timed_stops`): leaving Marylebone, the ARRIVAL at each stop
  (the first of a printed arr/dep pair); coming in, the DEPARTURE (the last). The Stations view's
  journey times and the basic-hour grid read these. Its output is `{ trains, order }`: the trains,
  and each book's station order (`row_order`, outward direction, longest block first).
  **The letter after a time is read, never sliced off** (`LETTERS`): `u` (pick up only) is not a
  stop for anyone leaving London and `s` (set down only) not one for anyone coming in, so each is
  dropped from that direction's stops — read as ordinary stops, nine of them moved the counts at
  Banbury, Bicester North, High Wycombe and Haddenham. `c` ("Arrives 8 minutes
  earlier") gives the arrival a passenger leaving London is told. An unknown letter stops the build:
  a new note must be read, not dropped. A bus is excluded by its `&` under Facilities — the books
  print CH as a bus's operator too.
  **Not represented:** note `A` on the 21:02 to Stourbridge Junction — it also calls at Langley
  Green, Old Hill and Lye, which no other kept train serves and which carry no times in the book.
- **`simplifier.py`** (fallback) reads the spreadsheets' arrival and departure columns. `+` in a
  time, and a class-5 headcode, mark empty stock.
- **`build.py`** writes each row as `[time, end, route, days, stops]`. From the books, a train in
  the main-line book or carrying the `H` note is the Aylesbury train via High Wycombe; from the
  simplifier, the route is read from the headcode and joined portions (`OXF RP` / `OXF FP`) are
  merged — its header says how. `STATION_ORDER` is the main-line book's rows, then the Amersham
  book's, a station in both (Aylesbury) taking its Amersham-book place — so every column of the
  basic hour reads downwards in travel order — and only stations some kept train calls at. A row
  only December's book prints goes after the row that precedes it there.

## December from the books

Before Chiltern published its December books, December came from the simplifier: a working
document with no calling points, compared against a public one. The books are the right source for
two reasons:

- **Every December train has its stops**, so every station is answered in full. From a stopless
  source, a station trains run THROUGH can compare only the trains that end there, or says it is
  waiting (`decemberKnown` in `trains-stations.js` — the rule for a stopless source).
- **Like-for-like times.** Measured against the books, every Amersham-line arrival into Marylebone
  was 3 minutes later in public than in the simplifier, the published weekday evening peak was
  reshuffled from the draft, and weekdays gained a train (157 → 158). Saturdays and Sundays matched
  the simplifier but for one Saturday train.

## Updating when a new issue arrives

Re-run every step, then update `CHANGE_DATE` in `build.py` if the timetable change moves.
`CHANGE_DATE` is the first day of the new timetable.
`FURTHER_CHANGES_UNTIL` is the last day of any changes Chiltern says it will still make after that
(its timetable page said 10 January 2027 for this issue, with "significant changes over the Christmas
and New Year period"); until then the page says those changes are not on it, naming Christmas and New
Year only when the weeks hold them. Read it off Chiltern's timetable page for each issue — the books
do not carry it.
`DEC_VALID_UNTIL` is the last day of the new books ("until Saturday 15 May 2027"); after it the page
says both timetables have ended. `LEAF_FALL` is Chiltern's autumn timetable — its end date, how many
minutes early London-bound trains run, and on which stations (all from its timetable page) — because
the previous Amersham-line book carried it and December's does not; the page says so on those cards.
Every date the page shows is derived from these (`dateWords`), so moving them moves every sentence.
