# SATIN_ONLY_PLAN.md — from "Satin by default" to "Satin only", with the old design kept recoverable

*The plan for retiring today's design (called "legacy" below) now that Satin is on every device (the default from v28.77;
the switch in Settings went at 2.0, 13 December 2026). Owner, 10 December 2026: Satin will replace legacy, and
**"it is really important that legacy design is preserved in history, in case people really hate the new design and
demand for legacy to be brought back. This is very unlikely."** Not version-stamped; not a runtime asset.*

**In one paragraph.** Satin is drawn over legacy today, so removing legacy is safe only once three things are true:
staff have lived with Satin long enough to say what is wrong with it (Part 0); legacy has been preserved in a form
somebody can actually bring back, *proved* by bringing back one page (Part 1); and it is taken out one page at a time,
each release small enough that a fault has one place to look (Part 2). Then, after a settling window in which every
page's move can still be undone by one revert, the drawing-over machinery goes (Part 3). **Part 2 starts only once
legacy is preserved, and no page after the first moves until the first page's restore has been rehearsed.**

**Words used here.** *Dress*: Satin's code restyling a page that was drawn in legacy, after it is drawn. *PR*: one
reviewed change, merged on its own and released as one version. *Revert*: a new change that undoes an earlier one;
history keeps both. *Tag* and *branch*: two kinds of permanent name for one moment of the code. *Test-only seam*: a
switch only the automated tests can reach. *Baseline*: a stored screenshot a test compares the page against.
*Fixtures*: the made-up roster and pay the tests run on. *Card page*: every page but the Calendar (each opens as a
stack of cards).

---

## Where it stands (16 December 2026, at v29.45: Part 2 done)

Every page draws itself in Satin: the card pages (2.1–2.9), the layer they share (2.10: `shared-cards.css`'s own rules)
and the Calendar (2.11: the end of `index-loading.css`, its markup and render code). No page has a dress, a flag check
or legacy's look. **What runs at run time is the shared machinery Part 3 removes**, after the settling window.

| Piece | Size | What it is |
|---|---|---|
| Satin's runtime, 5 modules (`satin-*.js`) | ~810 lines | The flag, the early start (card pages only), the card pages' starter, and what every page shares at run time (`satin-common.js`, started by `satin-dress-cards.js`: its `MOVED` table lists every page, the Calendar too; its `PAGES` table is empty) |
| Satin's styles | none | Every page's are its own sheet's; the join and its last sources (`design/satin/index/`) went at 2.11 |
| Modules that ask the flag | 1 | `satin-boot.js`; `satin-common.js` and `guide-print.js` borrow only `emojiOnWindows` (see Part 3) |
| Legacy marked `SATIN-MOVE` | none | The last two went with the Calendar (2.11) |
| Screenshot baselines | 51 (`e2e/visual-baselines/`) | Satin's render; the Calendar's are refreshed from CI's render with its move |

**Laid out for removal (v29.04, v29.05, v29.10).** Each page's Satin was its own files: its dress, `satin-dress-<page>.js`,
and its rules, `design/satin/<page>/`, both gone with the page in Part 2. **What of legacy existed only because of Satin**
was marked `SATIN-MOVE` and listed by page in `test/satin-move-marks.test.mjs`; each page's PR deleted its own. The
machinery (`satin-flag`, `-early`, `-boot`, `-common`, `-dress-cards`) goes in Part 3. **The `body.satin*` classes keep their misleading names**
(`satinadmin` is every card page's but the Selector's, `satinpage` the Calendar's and the Selector's): renaming them
touches ~2,800 source selectors to tidy names that go with each page anyway. Each module's `BODY` lists a page's.

**What of legacy stays:** the season's two cards (Christmas and the New Year keep their own look; owner,
9 December 2026); and every page's print rules for WHAT prints and where pages break. Satin's paper (owner decision 8)
restyles every printout (v28.84, v28.93), and the legacy print LOOK rules go with each page's move. Removing legacy means removing what Satin
replaced, not every legacy rule.

The dress is the cost of being able to switch. It is why Satin has had timing faults (a title shown once in legacy's
words, then shortened a frame later) and why the tests have to check each page in both designs. **A Satin-only app
draws itself in Satin, and the dress goes.** `SATIN_DESIGN_LANGUAGE.md` already marks each piece of it TRANSITIONAL.

---

## Why legacy is not kept in the code, switched off

*The owner's question, 11 December 2026: would it be better to keep legacy's code but disconnected, so that it neither
slows Satin nor is drawn first, for a few weeks until Satin settles?*

**The plan meets that aim:** legacy is kept whole, and working, at the tag (Part 1); it leaves what phones load one
page at a time (Part 2); and each page's way back stays one revert for weeks (the settling window, below).

**What legacy costs Satin today.** Every page still downloads legacy's stylesheets and draws legacy's markup, and only
then is dressed. Staff do not see legacy first: a card page waits behind Satin's loading sheet until the dress has run
(`satin-early.js`, `satin-wait`). But they see Satin later than they would if the page drew it directly, and the watcher
re-dresses after every change the page makes. A page loses that cost on the day its Part 2 PR ships.

**Why legacy cannot just be unplugged and left in the code:**

- **Satin stands on it.** Satin's rules are written as changes to legacy's: every size, gap and layout rule Satin does
  not restate is still legacy's. Unplug legacy's stylesheet and the Satin page falls apart with it. Making Satin stand
  alone on a page *is* that page's Part 2 PR; there is no cheaper switch.
- **An unplugged copy stops working.** Untested, and styling markup that changes with every Satin fix, it would
  soon no longer fit the pages, and the "quick" restore would fail on the day it was needed.
- **The repo's checks would trip on it.** The service worker's file list, the file index and the colour checks would
  either send dead files to every phone or need exemptions.
- **The tag already is that copy**: exact, working, with the switch, and kept for good.

## The settling window: a short way back while Satin settles

The way back gets dearer as Satin moves on, so the plan keeps it short for the weeks that matter:

| When | The way back | What it takes |
|---|---|---|
| A page's move has a fault | Revert that page's PR: the page goes back to Satin drawn over legacy, as today | One PR through CI: under an hour, until Part 3 |
| Staff want legacy back | Revert 2.0 as well, and the shared layer's PR (step 10) if it has gone: the switch returns, and every page not moved (or moved back) can wear legacy again | One PR undoing several: a few hours, until Part 3 |
| After Part 3 | Restore from the tag, page by page | A day or more: every fix made to Satin since the tag is redone or let go |

**So Part 3 waits.** It deletes the dress machinery a reverted page would need, so it is what ends the cheap way back.
It starts **no sooner than three weeks after the last page (the Calendar) has moved** (owner, 11 December 2026), and
only with no open complaint about a moved page. Until then, any page's move can be undone by one revert.

A revert is clean while no later PR has changed the same files. Steps 10 and 11 change what every page uses, so a page
reverted after them is proved by its tests, never assumed. **Every revert takes a new version number**: undoing a PR
also undoes its `APP_VERSION`, and a number lower than `main`'s is refused by CI and would never reach a phone, so the
revert is followed by `npm run bump`. **The switch's stored answer is never deleted**
(`myb_satin_calendar` stays on each phone, unread from 2.0): it is harmless, and if 2.0 is ever reverted, a phone that
had turned Satin off goes back to legacy without its owner doing anything.

---

## Part 0 — the safety period (ended 13 December 2026)

Satin was the default from v28.77 with the switch kept, so who turned it off, and why, was the evidence. **Ended
early by the owner, 13 December 2026: "The new design is reliable"**, and the removal runs straight through, Calendar
last (decision 1). It had been set to run to January, across the new timetable (it started that day), Christmas leave
and the busiest Calendar weeks. **Said in it:** the Calendar, mostly liked; some find the month less scannable. Left
unchanged on purpose (owner): they may need time. Ask again once it has settled; still said then, it is a fault to fix.

---

## Part 1 — preserve legacy, and prove it can come back

**Steps 1–3 done, 13 December 2026, at v29.14** (`aae81acf`; the owner pushed the names, decision 6):
1. **The tag `legacy-design-final`** marks the last moment legacy was whole *with the switch*, so bringing it back
   brings the switch too.
2. **The branch `archive/legacy-design`**, at the same commit, never merged or deleted, browsable on GitHub.
3. **The restore guide, docs/archive/legacy-design/README.md**, for a reader who has only it: how legacy looked
   (pictures and printouts from the fixtures, names replaced: a 50 MB zip on the tag's release, not in the tree), the
   way back at each stage, what that costs (`git log legacy-design-final..main`), and why it went.

4. **A dry run (done, after 2.1):** the guide's own words, followed twice on a scratch branch: 2.1 reverted (the page
   dressed Satin again), then 2.0 too and the switch off (legacy). An unfollowed restore guide is a guess.
5. **The test work, sized (13 December 2026):** the suite with Satin forced on, at v29.13. **Computer**, Chrome's
   engine: 435 of 2,217 fail; Safari's engine 432 of 2,437 (the same tests: the design, not the browser).
   **iPhone**, Safari's engine: 237 of 2,437. Each failure is a test of legacy's look that the page's PR rewrites or
   deletes.

   | Step | Page | Computer | iPhone |
   |---|---|---|---|
   | 2.0 | Satin's own tests (`satin-pages`, `satin-calendar`) | 9 | 18 |
   | 2.1 | Settings | 10 | 5 |
   | 2.2 | Links Selector | 18 | 3 |
   | 2.3 | New CEA Link | 13 | 7 |
   | 2.4 | Trains | 8 | 5 |
   | 2.5 | Operations | 12 | 7 |
   | 2.6 | Link Designer | 11 | 7 |
   | 2.7 | The guides (with the glossary) | 28 | 21 |
   | 2.8 | Pay Calculator | 25 | 15 |
   | 2.9 | Admin | 46 | 13 |
   | 2.10 | Shared: `pages`, `axe`, pickers, drawer, print, sign-in, sizes, colour | 111 | 61 |
   | 2.11 | Calendar | 155 | 75 |

## Part 2 — retire the switch, then remove legacy page by page

**2.0 · Retire the switch (one PR). Built 13 December 2026, v29.17.**

- The Settings card goes, and `satinWanted()` (and `satin-early.js`, which asks the same question) answers yes on
  every real device, whatever the phone had stored. The stored answer stays (the settling window says why).
- A **test-only seam** (`window.__E2E_LEGACY_DESIGN`, defined by `e2e/fixtures.js` and read by `satin-early.js` and
  `satin-flag.js`) keeps legacy reachable *for the suite alone*. The legacy-look tests keep guarding legacy until each page's own PR
  deletes them (`e2e/fixtures.js` says why the seam is a global of its own). Without the seam, this PR would have to rewrite every one of them at once.
- **Words that mention the switch** change with it: the Settings card and its tips go; OPERATIONS_REFERENCE.md,
  KNOWN_LIMITATIONS.md and the design guide. The Team View notice kept both its wordings until the Calendar's
  move deleted the legacy one (2.11).
- **Devices that had turned Satin off are switched without asking or a notice** (owner, 11 December 2026: decision 3).

**2.1 onwards · One PR per page**, smallest and least used first, so the method is proven where a mistake costs least:

| Order | Page | Why here |
|---|---|---|
| 1 | Settings | Small, few states, no roster writes |
| 2 | Links Selector | Self-contained; shares the Calendar's grid, so it rehearses step 11 |
| 3 | New CEA Link | Self-contained |
| 4 | Trains | Static data, many states |
| 5 | Operations | Admin-only audience, many cards |
| 6 | Link Designer | Paused for staff: the least exposure of any page that writes |
| 7 | The five guides | One shell (`guide-shell.css`; Satin's folder and dress module, both gone at 2.7) |
| 8 | Pay Calculator | Money: `npm run test:payslip-local` before and after |
| 9 | Admin | Every write path; the week grid is the densest screen |
| 10 | The shared layer: the drawer, pop-ups, sign-in card, loading sheet | `shared-*.css` and `overlay.js` reach every page, so they go once every card page has moved |
| 11 | Calendar | Last because it is the most used, and the biggest: the splash, its dress, Team Week View, the day sheet |

**Done (13–15 December 2026): 2.1 Settings (v29.18), the dry run (step 4), 2.2 Links Selector (v29.19), 2.3 New CEA Link
(v29.20), 2.4 Trains (v29.21), 2.5 Operations (v29.22), 2.6 Link Designer (v29.23), 2.7 the guides (v29.24), 2.8 Pay
Calculator (v29.34), 2.9 Admin (v29.39), 2.10 the shared layer (v29.43), 2.11 the Calendar (v29.45).** Learned:
- Rules keep their `body.satin<page>` prefix until step 10; the page keeps `data-satin-wait` and joins `MOVED` in
  satin-dress-cards.js.
- What the dress built becomes markup only where nothing at run time decides it (the Selector's arrows wait hidden in
  the markup and move into each month's heading at run time). What the dress waited for is still waited for.
- Words the dress rewrote are written at the source.
- A run-time line is in the markup and rewritten by the script; the test seam skips moved pages (fixtures.js).
- A test that used the page only to host a shared part (sign-in card, drawer, header) moves to Admin.
- A page's tests meet Satin for the first time at its move, and find what Satin lacked (2.4: three gaps, each now guarded).
- A page of several sheets takes Satin's rules at the end of its last, so the cascade is unchanged (2.5).
- A page whose early start only hid today's design (the guides) drops `satin-early.js` with its dress (2.7).
- Words the dress wrote on a shared control are handed to it by the page (2.8: `select-sheet.js` → `face`, `drawName`).
- Rules joined into the shared Satin sheet (loaded before the page's sheets) OPEN the page's first part (2.9: `admin.css`).
- What the dress decided from the screen stays run-time code in a page module (2.9: `admin-week-head.js`).
- Today's shared layer was the Calendar's alone in the suite from 2.9; at 2.10 its tests moved to Satin.
- The shared rules close shared.css's last part, `shared-cards.css`, where the Satin sheet was linked (2.10). Legacy is
  deleted by machine where a Satin rule sets the same property on the same selector for every page's body class; the
  rest is what Satin stands on, and stays.
- Proof: every state and printout before and after, pixel for pixel. Restore: revert every step, then bump once.
- What the dress built from the page's data is render code (2.11: each day's face, `cellFace`, and the month heading's
  shape); which panel holds the real controls stays run-time (`calendar-month-head.js`), the Selector's month with it.
- A page with a splash of its own drops `satin-early.js`: its splash rules become its own (2.11). Legacy is deleted by
  machine on both pages a sheet serves (the Calendar's and the Selector's), on paper too for a rule that prints.
- The suite's legacy default had hidden Satin faults from it: 2.11 fixed six (days past their columns, two fades, the rail).

**Each page's PR does the same six things:**

1. **Satin's rules become the page's own.** They move from the page's folder, `design/satin/<page>/screen.css`, into
   the page's stylesheet, without the `body.satin<page>` prefix but **still inside `@media screen`**, and the legacy rules
   they replaced are deleted. Every page has Satin paper, so its `design/satin/<page>/print.css` and the shared masthead
   (the end of `shared-cards.css` since 2.10) move into the page's `@media print` the same way, and legacy's print LOOK rules they replaced go; the page's own rules for
   what prints and where it breaks stay, and the season's cards always. The page's folder and its row in
   `join-satin.py`'s `SHEETS` are deleted and the rest re-joined; the page's served `*-satin.css` is deleted with its `<link>` and its entry in `scripts/app-pages.mjs` →
   `STYLESHEET_PARTS`, and `npm run generate:copies` takes it off the
   service worker's list. Two were shared (shared-satin.css until step 10, index-satin.css until 11; both gone), so a
   page moved only its own rules out of them; the join went with the last (2.11).
2. **What the dress added becomes markup.** Page heads, chips in hints, shortened titles, the door: drawn by the page's
   HTML or render code. Then the page's dress module, `satin-dress-<page>.js`, is **deleted**, with its line in
   `satin-dress-cards.js` → `PAGES`, its key in `satin-boot.js` → `BOOT_PAGES` and in
   `test/satin-dress-cards.test.mjs` → `CARD_PAGES`, its name in `satin-early.js`'s preload list, and the
   `data-satin-wait` mark on the page's `satin-early.js` tag (each a test fails without). The timing faults go with it.
3. **The flag checks go** from the page's app module.
4. **The tests follow.** That page's legacy-look assertions are rewritten to assert Satin's look, or deleted where
   `satin-pages.spec.js` already proves it; its Satin tests stop switching Satin on; its screenshot baselines are
   refreshed from CI's render (`scripts/refresh-visual-baselines.mjs`).
5. **Print is checked:** `npm run test:e2e -- e2e/print.spec.js`; where the page has Satin paper, its PDF compared
   with `experiments/print/capture.spec.mjs`'s Satin capture from before the move (it must not change), and the page
   printed once by eye.
6. **The usual release:** `npm run bump`, CI green, merge, `npm run test:live`. One page per release. **Expect a few
   "Update arrived mid-load" entries in the Error Log after each move**: a move deletes or renames modules and
   exports, and a phone opening as the release lands can load one file from each version (`isMidLoadUpdateError`,
   `client-errors.js`). Each heals on the next load; a phone older than v28.89 reports it unlabelled.

## Part 3 — remove the machinery

Once every page draws itself, **and the settling window has run** (three weeks after the Calendar's move, no open
complaint about a moved page):

- **First move `emojiOnWindows` out of `satin-flag.js`** (to a shared module of its own): the guides' print module
  (`guide-print.js`) imports it, and nothing else of the flag, since 2.7. Deleting the flag first breaks every guide.
- Delete what is left of the machinery: `satin-flag.js`, `satin-early.js`, `satin-boot.js`, `satin-common.js` and
  `satin-dress-cards.js`, whose run-time parts every page still starts (the rail, Satin's paper masthead, the shared
  marks: the Calendar imports it in `calendar-app.js`) move into the pages first; the `body.satin*` classes; the test seam.
- Archive `experiments/livery/` (its prototypes and probes) under `docs/archive/`.
- Move `design/satin/SATIN_DESIGN_LANGUAGE.md` to `docs/` as **the** design guide, without its TRANSITIONAL sections, and point
  `.claude/rules/css-tokens.md` and CLAUDE.md at it.
- `npm run generate:copies` and `npm run generate:file-index` (the service worker's file list and the index).

---

## Owner decisions

| # | Decision | Recommendation |
|---|---|---|
| 1 | How long the safety period runs, and what ends it | **Changed (owner, 13 December 2026):** ended that day ("The new design is reliable"); straight through, Calendar last. Was: the second week of January |
| 2 | Whether to count devices that turn Satin off | **Decided (owner, 11 December 2026):** not now — only if doubt remains at the end of the period |
| 3 | A notice for devices that had turned Satin off, at 2.0 | **Decided (owner, 11 December 2026): no notice** — those devices are switched silently |
| 4 | The page order in Part 2 | **Decided (owner, 11 December 2026):** as above, the Calendar last |
| 5 | Where legacy's screenshots live | **Decided (owner, 11 December 2026):** a zip on a GitHub release of the tag — beside the code they show, but not in every copy of the repo (about 50 MB) |
| 6 | The go-ahead for the tag and the archive branch | **Decided (owner, 11 December 2026):** at Part 1, not before — pushed after a last check of the commit they mark |
| 7 | How long the settling window runs before Part 3 | **Decided (owner, 11 December 2026): three weeks** after the Calendar's move, with no open complaint about a moved page |
| 8 | Whether print gets a Satin look | **Done** (v28.84, v28.93); it moves with each page (Part 2, step 1) |
| 9 | A bug report names the design it came from (Part 0) | **Done** (v28.78, v28.80) |

## Size

Part 1: one session. Part 2: twelve PRs (2.0, then the eleven steps above): most a day each, Pay, Admin and the
Calendar several days each. Part 3: one PR, no sooner than three weeks after the last page. Started 13 December 2026,
straight through (decision 1), so Part 3 is three weeks after the Calendar's move at the earliest: legacy stays one
revert away until then, and at the tag for good. Every step leaves the app working and
the suite green, so the work can stop at any point with nothing half-done reaching staff.
