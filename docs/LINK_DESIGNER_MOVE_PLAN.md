# LINK_DESIGNER_MOVE_PLAN.md — giving link design its own home

*Agreed by the owner on 22 December 2026: yes to all five decisions. **Stages 1 to 3 are done, and so are steps 1 and 2 of
Stage 4**, brought forward from February by the owner on 23 December on four conditions, each checked
(`DECISIONS.md` → "The Link Designer page removed"). The new home is `Garethdavidmiller/Linksdesigner`.*

*Still to come: `docs/links-26` leaves once Balanced V6 is on the roster (owner, 22 December; `links-bilingual`'s tooling reads its `maths/`), and the back end closes when
the owner says (`ROADMAP.md` → "Link Designer: close the back end").*

*Two changes to the plan. **The new repository is public, not private** (owner, 22 December), so ideas nobody has been shown
stay out of it. **The last working version is a commit, `45c27b4d3`, and a full copy in the new home, not a tag.** Figures
marked **measured** were taken on 22 December, at v30.56, and the text below is the plan as it was agreed.*

## In one page

**Recommendation: move link design into its own repository, built around Claude Code sessions, and take the
Link Designer page out of the roster app. Do not move the page as it is.**

- **The value is not in the page.** The designs came from sessions using about 70 scripts and a small set of maths
  files. That part has almost no ties to the app: copied into an empty folder, it gave the same league table to one
  decimal place (**measured**).
- **The cost is in the page.** With its engine it is 13% of the app's JavaScript, nobody can open it, and 64 of the 362
  changes made since it was paused edited it (**measured**).
- **Copying files is not enough.** I gave a fresh session those files and 12 real questions. It got the facts right,
  but it needed 45 files to do it, could not read the history, and found a checking script that passes broken rotas.
- **So the real work is the knowledge**: turning a history too long to read into a few short pages, one honest checking
  command, and an exam a new session must pass before anything is deleted here.
- **Nothing changes for staff.** The New CEA Link and Links Selector pages stay in the app.
- **When:** the new home can be built now, without touching the app. The page leaves the app after the new link has
  started and settled: February 2027 at the earliest.

**The five decisions are at the end. All five were agreed as recommended.**

---

## 1. What we have today

"The Link Designer" is really four things. They need different answers.

| Part | What it is | Size (**measured**) | Who uses it | What should happen |
|---|---|---|---|---|
| **The engine** | The maths: hours, rest, fatigue, limits, train cover | 11 modules, 3,750 lines | The design scripts; two live pages use a few lines of it | Moves |
| **The design workshop** | `docs/links-26` and `docs/links-bilingual`: rules, history, scripts, every design, sheets and decks | 74 scripts (17,500 lines), 38 MB | Claude Code sessions | Moves |
| **The page** | `link-designer.html`: grid, painting, saving, co-editing, compare, print | 36 more modules, 9,100 lines, with its own styles | Nobody since 27 November 2026. The owner is the only named designer | Preserved, then removed |
| **The staff pages** | New CEA Link and Links Selector | Separate | CEAs, now | Stay in the app |

**Why the page cannot simply be lifted out.** It uses 89 of the app's shared modules (20,500 lines): sign-in, the menu,
pop-ups, saving, the Satin styles (**measured**). A copy would be a second app to keep up to date, with its own
sign-in and security rules, for a tool used by one person every few years.

**What carrying it costs now** (**measured**):

- 12,900 lines of JavaScript (13% of the app), 2,250 of styles, and 23,700 lines of tests (9%).
- A third of the project's documentation, by line.
- 64 of 362 changes since the pause edited these files. 59 of the 64 were mainly about something else, and had to
  include it.
- Two automatic runs every night, about 30 minutes of computer time between them. The latest one failed
  (issue #2259), on a page nobody can open.

## 2. What makes a design session good

The aim is a session there that is as well informed as one here. That is not one file. It is seven things, and most
of them are only partly written down.

| What a good session has | Where it lives today | In the new home |
|---|---|---|
| Your rulings, in your words | Spread through a 656 KB history, code comments and `DECISIONS.md` | The **Rulings** page: one line each, with date, quote, and whether it still stands |
| What has been tried, and why it failed | The history only | The **Tried** page: every idea and design, including the deleted ones |
| The rules as numbers | `RULES.md`, plus copies typed into scripts | One settings file per link, read by every script |
| What each figure means, and its traps | Script headers | The **Measures** page |
| How a design is made, start to finish | The history, as a story | The **Method** page, and skills that carry it out |
| Tools that can be trusted | 74 scripts, 123 switches, no list of the switches | About 25 kept, with one checking command |
| Working habits: measure first, check twice, plain English | `CLAUDE.md` here | `CLAUDE.md` there |

**The fresh-session test** (22 December 2026). One new session, only the copied files, 12 questions with known answers:

- **Good:** the facts it needed were in there. It worked out a 28-line link's contract and duty limit correctly, and
  judged a trial swap properly.
- **Slow:** about 45 files opened. The history is about 164,000 tokens, too long to read whole, so it searched.
- **Not found:** why V6 won, and any single list of the naming rules. Who decides was missing too, because that is
  written in the app's `DECISIONS.md`, which a plain copy leaves behind.
- **Dangerous:** the candidate checker reports `hard=0` (no hard limit broken) for a rota with only 6h 25m rest, and
  for one an hour short of the contract. It gives full marks to a Sunday duty finishing at 23:55, after the station has
  shut. I repeated all three. **Balanced V6 is not affected**: its shortest rest is 14h 20m and its contract is exact.
- **Easy to get wrong:** `check.mjs` sounds like the script that checks a rota. It checks the tools, not your rota.
  And a swap that added two fatigue warnings *raised* the league score.
- **Incomplete:** ten scripts have the link's shape typed into them. The README names six.

## 3. The options

| Option | Good | Bad | Verdict |
|---|---|---|---|
| **A. Leave it paused** | No work | The cost above continues; knowledge fades | No |
| **B. Own repository for sessions, page preserved then removed** | Removes the cost; best sessions | Real documentation work | **Yes** |
| **C. Move the whole page into its own app** | Keeps the grid editor exactly | 20,500 shared lines to copy and maintain; own sign-in and rules | No |
| **D. A folder in this repository with its own `CLAUDE.md`** | Cheapest | Still public; loads the app's instructions; still in this repository's tests | Fallback |
| **E. Delete it and rely on git** | Cheapest to run | The knowledge is effectively lost: nobody searches 4,367 commits | No |
| **F. B, plus a small workbench page later** | A person can move duties by hand, with no login | A little to build | **Yes, when somebody needs it** |

**The workbench (F)** is the "own app" part. One self-contained page: open a rota, change cells, watch every check
update, compare it with today's link, print it, save the file. It would use the same engine as the sessions, so the
two could never disagree. No accounts, no database. A session hands it over as a private link or a file.

## 4. The new home

**Where:** your account already has an empty repository called `Linksdesigner`. It is public, and stays so (above).

```
CLAUDE.md            how to work here, and the map. Short: always loaded
START_HERE.md        where things stand today, on one page
knowledge/
  RULINGS.md         your decisions, in your words, dated, live or replaced
  TRIED.md           every design and idea: what it was, what it scored, why it went
  METHOD.md          from "we need a new link" to a printed pack
  MEASURES.md        what each figure means, how it is counted, where it misleads
  PEOPLE.md          who leads, who decides, and what may be said to colleagues
  SOURCES.md         where each fact comes from, and how sure we are
  GLOSSARY.md        cover week, line, closing week, league, fingerprint
  EXAM.md            the questions a new session must get right
links/
  cea-26/            settings, rules, designs, results, sheets, decks
  bilingual-6/       the same shape
  _template/         copy this to start the next link
engine/              the maths, with its tests
tools/               judge, search, compare, league, sheet, deck, handover
record/              the full history and the retired scripts, for looking up
.claude/skills/      start-link, judge, what-if, read-a-rota, search, sheet, record
.claude/rules/       engine, tools, wording: loaded only when those files are open
```

**Rules for the documents**

1. **Short pages are loaded; long ones are looked up.** `CLAUDE.md` and **Start here** together stay under 6,000 tokens.
2. **Every ruling says whether it still stands.** The history is full of true statements that were later replaced.
3. **Every fact has one home.** Everything else points to it.
4. **No dead ends.** Today's files point at commits and documents a new repository would not have, including two
   24-line designs the README offers as starting points. Those come too. A test fails on any reference to a missing file.
5. **Every session writes back.** A design cannot be committed without its row in the **Tried** page; a new ruling goes in
   the **Rulings** page before the session ends. The commit check enforces the first.

**One checking command.** `npm run judge <rota>` prints every rule with a pass or a fail and stops with an error on any
broken hard limit. The three bad rotas above become its first tests, and each rule gets a rota that breaks it.

**One settings file per link.** Lines, cover weeks, contract, ceiling, opening hours and ticket office times are written
once. Every script reads them, so "28 lines, 6 cover weeks" is a settings change, not a hunt through ten scripts.

## 5. How you would use it

From your phone, as now: start a new session, choose `Linksdesigner` instead of `roster-app`, and say what you want.

| You say | It does |
|---|---|
| "Where are we?" | Reads the **Start here** page and answers |
| "Two more people on a Saturday. What does that cost?" | Runs the what-if and gives the trade in plain words |
| "Somebody has sent me this rota" (with a photo or a file) | Reads it cell by cell, refuses what it cannot read, then judges it |
| "We need a 28-line link" | Asks you only what it cannot know, then sets the link up from the template |
| "Make the sheet for the meeting" | Builds it and shows you pictures before calling it finished |

The RMT rep needs no account anywhere. They get a sheet, or a private link to the workbench once it exists.

## 6. How the two repositories work together

They never depend on each other while running. Two small files cross, by hand:

| File | Direction | Holds | Check |
|---|---|---|---|
| `today.json` | App to designer | Today's rotas, as patterns only | No names. The designer says how old its copy is |
| `handover.json` | Designer to app | The agreed rota, its name, code and start day | A fingerprint of the cells; the app refuses a file that does not match |

This also makes the next link easier here: the app reads one file instead of having code written about each design.
**January's change to Balanced V6 does not wait for this.** The app already holds that rota.

## 7. The stages

Each stage ends with a test, and the next does not start until it passes. **Stages 1 to 3 change nothing staff see.**

### Stage 1: build the home

- Copy the engine and its tests, both link folders, and the missing references.
- Start its history fresh. Bringing the old commits would carry about sixteen 15 MB zips and mix in the app's changes.
- Set up its cloud environment: the solver packages (`ortools`, `pulp`), Chromium, LibreOffice.
- Sort the 74 scripts into tools to keep and a record. Some no longer run and say so.
- Keep its automatic checks small, about two minutes. A private repository has a monthly limit on free check time; this
  public one does not.
- Build `judge` and the settings file.

**Done when:** every design's fingerprint, scorecard and league score matches today's exactly; the three bad rotas are
refused; and a 28-line trial runs from a settings change alone.

### Stage 2: write the knowledge

- **Write the exam first**, from the history itself. Written afterwards, it would only test what the summaries kept.
- Work through the history, `DECISIONS.md`, the page's rules and reference, the module headers and the change
  descriptions on GitHub. Every ruling and every dead end gets a line.
- A second session then checks the summaries against the history, section by section, looking for what was lost or bent.
- **Ask the two long-running sessions for what they know**: this one, and the one called "Roster App". Do this before
  either is closed. This machine's own copy of the conversation starts on 25 November, after most of the designing.
- You read the **Rulings** page once and correct it. It is the only page that needs you.

**Done when:** every section of the history is accounted for in the **Tried** page or the **Rulings** page, and no reference is broken.

### Stage 3: prove it

- **The exam:** about 30 questions, including the 12 already used and the traps in section 2. Three fresh sessions sit it.
  Ten questions stay hidden from whoever wrote the knowledge, and you add five of your own.
- **Pass mark:** every "must not get wrong" question right in all three, nine in ten of the rest, and each answer found in
  the short pages without searching the history.
- **A real job:** one full what-if, from question to printed sheet.
  **Result, 22 December:** three sessions, 40 questions each, none wrong; 102 of 120 answers complete. After the gaps were filled, a retake of 15 had 13 complete. One
  answer marked "must not get wrong" still left out a cost that its page gives.
- **You compare:** ask the same real question here and there. If the answer there is not as good, it is not finished.

**Then the workshop leaves this repository** (its documents, scripts and 38 MB of files), so there is only ever one
living copy. No staff page reads them. About a dozen tests do, and they switch to stored fingerprints in the same change.
The paused page keeps its own copy of the maths until Stage 4; nobody edits it.

### Stage 4: take the page out of the app

**Not before the new link has started (provisionally 17 January 2027) and had two quiet weeks.** Three small releases:

1. **Save everything.** Mark this version with a permanent tag, `link-designer-final`: a complete working app with the
   page in it. Prove it by starting it once. Add a temporary admin button that downloads every saved design, staffing
   setup and binned design, and put that file in the new repository.
2. **Remove the page.** First move the few things the staff pages use into a small file of their own (day names, the
   cover-week test, the shift kinds, the three designs). Then remove the page, its tests and its nightly run. The old
   address goes to the Calendar.
3. **Close the back end.** Remove the two database rules and the designer permission. This goes last, on its own, after
   the app without the page is live. The saved data is deleted only when you say so.

**Done when:** the New CEA Link and Links Selector pages look and behave exactly as before, and the live check passes.

### Stage 5: the workbench

Only when somebody needs to move duties by hand. The next link will probably be the moment.

### Stage 6: look at the two staff pages

By about March, New CEA Link and Links Selector will have done their job too. Ask then whether each still earns its place.

## 8. What could go wrong

| Risk | What prevents it |
|---|---|
| Knowledge is lost in the move | Nothing is deleted here until three fresh sessions pass. The full history goes too, unedited |
| A summary gets a ruling wrong | Each line quotes you and gives its date and source; you read that page |
| The rep asks for a change in January | Whichever copy is live handles it: this one until Stage 3 passes, that one after |
| Two copies drift apart | They overlap only during Stages 1 to 3, and the old one goes the day the new one passes |
| The exam is passed by teaching to it | It is written first, part of it is hidden, and you add your own questions |
| Removing the page breaks a staff page | Their shared lines are moved and tested first, in the same release |
| We want the old page back | The tag is a working app, tested before anything is removed |
| The new home goes stale after two quiet years | Every session starts by re-checking the known designs. If a figure has moved, it says so before doing anything else |
| Private matters end up public | Both repositories are public. An idea nobody has been shown is sent to the owner as a file and not committed until they say; no name, pay or leave record goes in either |

## 9. Other ideas

1. **A rule for paused features.** Overtime and the Link Designer were both paused "for now". Give every pause a date:
   after 60 days, bring it back, move it out, or remove it.
2. **Judge the other links.** Given a settings file of its own, each of today's CES, Dispatcher and bilingual links could
   be checked for rest and fatigue the same way as a new CEA design.
3. **A six-month "how is the link doing?" check.** Compare what Balanced V6 promised with how it has gone, in totals only,
   never by name.
4. **Keep the timetable files.** The train figures come from files that are not in the repository. Keep them
   somewhere of your own, so the next timetable change can be measured rather than typed.
5. **Record why people chose V6.** The result is written down; the reasons are not. Ask the RMT rep now, while it is
   fresh. It is the most useful thing the next design could start from.
6. **Get the staffing levels and the 13-day limit in writing.** Both still rest on what was said.

## 10. How much work

Rough figures for me: about an hour each for Stages 1 and 3, one to two hours for Stage 2, and one to two hours for
Stage 4, much of it waiting for checks (13 minutes a release today). The exam uses a noticeable amount of your Claude
allowance: one sitting of 12 questions used about 270,000 tokens, though shorter pages should cut that a lot.

For you: the two settings in Stage 1, about half an hour reading the **Rulings** page, and the comparison in Stage 3.

**If you want the smallest useful version:** Stage 1, plus the **Start here**, **Rulings** and **Tried** pages. That keeps most of
the value. What it gives up is proof that a new session is as good as this one.

**What leaves this repository in the end:** about 12,500 lines of app code, 3,000 of styles and page, 23,700 of tests,
17,500 of scripts, 10,000 of documents, and 38 MB of files.

## 11. Your decisions

| | Question | I recommend |
|---|---|---|
| 1 | Own repository, with the page preserved and removed? | **Yes** |
| 2 | Use the empty `Linksdesigner`? | **Yes**, and public |
| 3 | Start Stages 1 to 3 now? | **Yes.** They cannot affect what staff see, and the knowledge is freshest now |
| 4 | Leave the page in the app until February? | **Yes.** Nothing risky while the new link is starting |
| 5 | Build the workbench now or later? | **Later**, when somebody needs it |

## 12. What the three passes changed

1. **First pass:** measured everything, and tested the idea by copying the engine out and examining a fresh session.
2. **Second pass:** looked for what would break. It corrected two figures; put the exam before the summaries; added the second
   reader and hidden questions; let the workshop leave as soon as the new home passes, so two copies never drift; kept
   January's change to V6 clear of all this; and added the private repository's limits.
3. **Third pass:** read it as you, on a phone, and as a session starting cold in two years. It added how you would use it, the
   smallest useful version and the start-up re-check, and limited one idea to totals, never names.
