# The legacy design — how to bring it back

*Written 13 December 2026, while the legacy design still ran beside Satin (v29.14), for a reader who has only this
page: most likely a future Claude Code session asked to bring the old look back. The plan it belongs to is
`docs/SATIN_ONLY_PLAN.md` (Part 1; `git show 9cb51ba7c:docs/SATIN_ONLY_PLAN.md`).
**Part 3 was done on 23 December 2026**, early, at the owner's word: the last row of the table under "How to bring it back"
is the one that applies now. Not version-stamped; not a runtime asset.*

**The owner, 10 December 2026:** "it is really important that legacy design is preserved in history, in case people
really hate the new design and demand for legacy to be brought back. This is very unlikely."

## What "legacy" means

The app's look before Satin: navy headers, white cards on the navy canvas, the raspberry Trains tabs, pill buttons with
an outline. Satin (the new design) was built **on top of it**: every page still draws legacy's markup and legacy's
stylesheets load first, and Satin restyles the page afterwards (the "dress", `satin-*.js`) with its own rules
(`*-satin.css`, scoped to `body.satin*` classes). Settings → **New Satin Design** switched a device between the two
(`localStorage` key `myb_satin_calendar`, `'0'` = legacy). Satin was every device's default from v28.77 (11 Dec 2026).

## Where it is kept

| What | Where | What it holds |
|---|---|---|
| **The tag `legacy-design-final`** | GitHub: `Garethdavidmiller/roster-app`, Tags | The exact code of the last release with legacy whole AND the switch still in Settings. Checking it out gives that app, both designs, exactly as staff had it. A tag is never moved. |
| **The branch `archive/legacy-design`** | GitHub, Branches | The same commit under a name you can browse. Never merged, never deleted. |
| **The picture pack** (`legacy-design-pictures.zip`) | GitHub → Releases → `legacy-design-final` | Screenshots of every page and its states in legacy, on a phone (375px wide) and a computer (1366px), and a PDF of every printout in legacy. Made from the TEST data (the e2e fixtures), every colleague's name replaced by "Colleague N" (`experiments/livery/anonymise.mjs`). About 50 MB, so it is not in the repository: in the tree it would be in every copy for good, and published by the Pages mirror, which serves the whole tree. |
| **This guide** | `docs/archive/legacy-design/README.md` | How to bring it back, what that costs, and why it went. |

To look at legacy as it was, run the app as the test suite does, which stands in for Firebase so no real sign-in is
needed: `git checkout legacy-design-final`, then

    LEGACY=1 LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
      --config=experiments/livery/playwright.config.mjs --trace off experiments/livery/states.spec.mjs

photographs every page's states in legacy into `experiments/livery/out/states-legacy/` (`DESK=1` for a computer). That
is how the picture pack was made. A real sign-in on a local copy does not work: the Firebase key only answers the two
published addresses.

## Where legacy lives in the code (at the tag)

- **Its stylesheets** — every page's own CSS, about 22,100 lines in 46 files: `shared.css` and its parts
  (`shared-base.css`, `shared-overlays.css`, `shared-header.css`, `shared-nav.css`, `shared-login.css`,
  `shared-cards.css`), and each page's sheet and parts (`index*.css`, `admin*.css`, `settings.css`,
  `links-selector.css`, `newlink.css`, `trains.css`, `operations*.css`, `paycalc*.css`, `link-designer*.css`,
  `guide-shell.css` and each guide's own). `scripts/app-pages.mjs` → `STYLESHEET_PARTS` lists each page's parts.
- **Its markup** — every page's HTML and render code. Satin added nothing to the markup that legacy cannot wear: Satin's
  additions (page heads, chips moved into hints, shortened titles) were drawn by the dress, after the page.
- **Its print** — 42 `@media print` blocks in those sheets. Satin's paper (v28.84, v28.93) restyled every printout; the
  legacy print LOOK is in the pictures' PDFs, and the rules for what prints and where pages break are still legacy's.
- **The switch** — `satin-flag.js` (`satinWanted`), `satin-early.js` (the early start), the Settings card
  (`settings.html` → the New Satin Design card, `settings-app.js`), and the flag checks in 16 other modules (`grep -l "satinWanted\|satin-flag" *.js`).
- **What exists only because of Satin** is marked `SATIN-MOVE` in the legacy files (`test/satin-move-marks.test.mjs`
  listed them by page).

## How to bring it back

Which way depends on how far the removal (the plan's Parts 2 and 3) has gone. **Every way ends with
`npm run bump`**: a revert also undoes the version number, and a number lower than `main`'s is refused by CI and never
reaches a phone. Revert every step FIRST and bump ONCE, at the end: a bump between two
reverts makes the next revert conflict on the version number alone (keep the newer number; nothing else in those two
files is a step's). A bump that crosses a 0.10 line (29.19 to 29.20) also asks for the stamped documents to be reviewed
and re-stamped before the commit hook will take it. Both found by the dry run of 13 December 2026, which followed this
guide twice on a scratch branch: Settings back as Satin over legacy with its tests passing, then legacy with the
switch off.

| What is wanted | When | How | Cost |
|---|---|---|---|
| One moved page back as it was | During Part 2 and the settling window (until Part 3) | Revert that page's Part 2 PR. The page is Satin drawn over legacy again, as before its move. | One PR through CI: under an hour |
| Legacy for staff again | Until Part 3 | Revert 2.0 (the switch's retirement) as well, and step 10 (the shared layer) if it has gone. The Settings switch returns; every page not moved, or moved back, can wear legacy. Phones that had chosen legacy go back to it by themselves: the stored answer (`myb_satin_calendar`) is never deleted. | One PR undoing several: a few hours |
| All of it | Any time | Revert Part 3, then Part 2's PRs newest first, 2.0 last. Prove each step by its tests, never assume: steps 10 and 11 change what every page uses. | A day or more |
| After Part 3, or if the reverts no longer apply cleanly | Any time | Restore from the tag, page by page: bring a page's legacy stylesheet, markup and flag checks back from `legacy-design-final`, then the shared layer and the switch. The pictures show what each page must look like. | A day or more, and growing |

## What it costs

Everything built or fixed after the tag was designed in Satin only. `git log legacy-design-final..main` lists it.
Bringing legacy back means either losing those changes or giving each one a legacy look by hand (the Trains page's
"Next out" card, v29.13, is the first example). The longer after the tag, the longer that list.

## Why it went

`docs/SATIN_ONLY_PLAN.md`: the dress that draws Satin over legacy costs every page a wait behind a loading sheet and a
re-dress after every change, and it has caused timing faults (a title shown once in legacy's words, then shortened a
frame later). Every page is tested in both designs. A Satin-only app draws itself in Satin, and the dress goes. Staff
lived with Satin as the default from 11 December 2026 before any of it was removed (the plan's Part 0); what they said
in that period is the evidence for or against.

## The pictures, page by page

The zip has three folders: `phone-375/` (a phone, 375 px wide, the whole page), `computer-1366/` (1366 × 768) and
`print/` (A4 PDFs; each `*.nobg.pdf` is the same printout with the browser's "Background graphics" off). The phone and
computer folders hold the same 75 names. `stuck-*` pictures are the screen, not the page, scrolled until a bar that
stays put is holding at the top. Every one was made from the test fixtures at the tag, with every colleague's name
replaced (the owner's own name stays; the New CEA Link page's own text names the union rep, as the live page does).

| Page | Pictures (`<name>.png`) |
|---|---|
| Calendar | `calendar-month` · `calendar-next-month` · `calendar-day-worked`, `-day-rest`, `-day-leave` (the day panel) · `calendar-month-sheet`, `-name-sheet` (the pickers) · `calendar-team` (Team View) · `calendar-leave` (the leave card) · `calendar-about` · `calendar-signin` · `calendar-sync-failed` · `stuck-calendar-team` |
| The drawer | `menu` · `menu-notices` (App Notices) |
| Admin | `admin-week` · `admin-sections` · `admin-name-sheet` · `admin-week-picker` · `admin-tips` · `admin-editing` · `admin-other` (the Other submenu) · `admin-row-error` · `admin-signin` · `stuck-admin-scrolled` · `stuck-admin-staged` · `stuck-tips` |
| Settings | `settings` · `settings-all-open` · `settings-signin` |
| Pay Calculator | `pay` · `pay-first` · `pay-period-sheet` · `pay-tips` · `pay-breakdown` · `pay-all-open` · `pay-signin` · `stuck-pay-total` |
| Trains | `trains` · `trains-lookup` · `trains-stations` · `trains-grid` · `stuck-trains-grid` |
| Links Selector | `selector-month` · `selector-compare` · `selector-help` |
| New CEA Link | `newlink` · `stuck-newlink` |
| Operations | `ops` · `ops-all-open` · `ops-review` (the roster import's review) · `ops-signin` |
| Guides | `guide-railcard` · `guide-staff` · `stuck-guide` |
| Link Designer (paused since October 2026; its code is at the tag) | `link-designer-page`, `-welcome`, `-empty`, `-built`, `-cell`, `-paint`, `-picker`, `-menu`, `-more`, `-rename`, `-bin`, `-import`, `-generator`, `-compare`, `-coverage`, `-checks`, `-tips`, `-paused`, `-signin`, `-print` (the screen in print media) |

**Printouts** (`print/<name>.pdf`): the Calendar's month at each height it prints (`calendar-4row-feb2026`,
`-5row-jul2026-mixed`, `-5row-dec2026-christmas`, `-5row-feb2027`, `-6row-aug2026`, and a long name,
`calendar-longname-jul2026`) · Team View's week (`team-week-jul2026`) · the Pay Calculator (`pay-ordinary`,
`pay-fullest`) · the Links Selector (`links-selector-month`, `-year`, `-mine`, `-compare`) · the guides (`guide-staff`,
`-pay`, `-railcard`, `-rangers`, `-fip`, `-fip-belgium`) · and an ordinary browser Print of each other page
(`admin-`, `settings-`, `operations-`, `trains-`, `newlink-browser-print`).

**To make the pictures again**, at the tag, with the switch off (`LEGACY=1` blocks it, whatever a state's opener sets):

    LEGACY=1 LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
      --config=experiments/livery/playwright.config.mjs --trace off experiments/livery/states.spec.mjs   # DESK=1: a computer
    MODES=today LD_W=375 npx playwright test --config=experiments/livery/playwright.config.mjs \
      --trace off experiments/livery/ldsatin.spec.mjs                                                  # LD_W=1366: a computer
    SATIN=0 OUT=<folder> npx playwright test --config=experiments/print/playwright.config.mjs --trace off

They land in `experiments/livery/out/states[-desk]-legacy/`, `experiments/livery/out/ld/` and `<folder>`. The states
run also photographs Satin's half of each `stuck-` pair (`stuck-*-satin.png`), which the zip leaves out.
