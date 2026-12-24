# DECISIONS.md — what has already been decided, so it is not re-argued

*Created 8 Sep 2026, split out of `ROADMAP.md`. Not version-stamped; not a runtime asset.*

**Every entry here is CLOSED.** The roadmap answers *what should we build next*; this file answers *what
did we already decide*, so a choice that was tried, measured or refused is not paid for twice. Each entry
is the decision, who took it and when, and what would reopen it. **The full argument behind each — the
measurements, the options weighed, the incidents — is in git: `git show 7823f9953:docs/archive/DECISIONS.md`**,
under the same heading or bold title (the record as it stood on 1 Dec 2026; read it before re-arguing one).

**A closed decision may still carry a TRIGGER.** "Declined" does not mean "never": the decision stands
until that evidence arrives, and arguing it again without the evidence is re-work. **If something here
reopens, MOVE it back to `ROADMAP.md` rather than copying it.** A new entry goes at the end, rule first,
in a few lines; its story stays in git (the commit that made it).

---

## Declined features

### Today / Next calendar strip — DECLINED
**Status:** Declined (owner, Sep 2026) · **Trigger:** staff actually asking "what am I doing today/next"
faster than the grid answers it. The month view is the product: today's cell is already highlighted, and
a strip would spend the grid's most valuable pixels on a glance nobody has reported needing. A revisit
must also wait on the Calendar's display gate (`CALENDAR_DATA.md`), so it is not even cheap.

### Pay Calculator — "More pay tools" grouping on phones — DECLINED
**Status:** Declined (owner, 3 Sep 2026) · **Trigger:** a staff report about the tail of the Pay
Calculator page. **Do not add instrumentation to test this idea.** Hiding the HPP and back-pay cards
behind one line would hide two money features from the members who most need to find them: their
headers TEACH an entitlement (`.claude/rules/paycalc.md` invariant 16). **A collapsed section is not
unused vertical space — ask what its collapsed state is communicating before hiding it.** Any grouping
must reveal before the `#payTransferCard` deep link scrolls. If revisited, start from the two gadgets
only, or make them look lighter rather than hiding anything.

---

## Decisions taken — recorded so they are not re-raised

- **A login whose name has no visible roster row is asked for a name** (owner, 1 Dec 2026): the first-run
  "Choose your name" prompt, never the default member's roster (`isFirstRun`, `calendar-member.js`).
- **A member's own saved roster can show for a moment before the phone learns of a password reset**
  (owner, 18 Nov 2026: acceptable) · **Trigger:** the own-roster copy's own (below). When access is
  refused the copy is deleted with it (`CALENDAR_DATA.md` 17).
- **No "sign out everywhere, keep the password" action** (owner, 13 Nov 2026) · **Trigger:** a lost phone
  whose finder signs in with the surname before the member has chosen a new password. The lost-phone
  Reset is the only all-devices sign-out; the gap: KNOWN_LIMITATIONS.md → "A lost-phone reset still
  leaves one narrow gap".
- **A short laptop window keeps the desktop's day cell** (owner, 13 Nov 2026) · **Trigger:** a laptop staff
  actually use where a five-row month's last week falls below the window. **Putting the badge and the time
  back on one line is the thing not to do**; the reasoning is the short-window block in `index-layouts.css`.
- **Admin's "Apply to multiple days at once" box stays open on a short laptop window** (owner, 14 Nov
  2026) · **Trigger:** a manager who has to scroll to reach the days they are editing. Folding it would
  hide the two steps that tell a manager the bulk route exists.
- **The prose measures stay in `ch` as written** (owner, 14 Nov 2026) · **Trigger:** a reader finding long
  notes hard to follow on a laptop (css-tokens.md → Reading measure).
- **The Newsletter button follows its latest issue** (owner, 14 Nov 2026) · **Trigger:** a newsletter less
  often than every six weeks. It shows while the latest issue is under six weeks old
  (`NEWSLETTER_RECENT_DAYS`, `newsletter-recency.js`); the words that move with it are held by
  `guide-app-parity.test.mjs`. An upload still notifies, and the notification still opens it.
- **The month grid takes no pinch-zoom** (owner, 10 Nov 2026) · **Trigger:** a member who needs to zoom
  the month and cannot. `pan-y pinch-zoom` needs a real iPhone and Android test first.
- **A payday counts as paid from 12:00** (owner, 10 Nov 2026) · **Trigger:** payroll moving the time pay lands.
- **Notifications after a sign-out are re-saved by the Calendar and Settings alone** (owner, 10 and 22 Nov
  2026) · **Trigger:** a member who signed in on another page reporting missed notifications.
- **A back-pay lump typed from the payslip carries no "fill in your hours" line** (owner, 10 Nov 2026;
  `paycalc-money-banner.js`).
- **Two workflow questions, both left as they are** (owner, 10 Nov 2026): a branch's manual deploy shares
  its workflow's queue with `main`, and a change to `firestore.indexes.json` alone still needs a bump.
- **A Spare week's leave costs at most four days** (owner, 21–22 Nov 2026) — CEA and CES only, by the grade
  held on the day; each day costs one and a week stops at four, in date order; **the cap follows the week
  as rostered** on the BASE roster, whatever an upload has since assigned; count only — every day is still
  written as leave (`pastSpareWeekCap`, `rosteredSpareDay`, `al-entitlement.js`; `projectAlBooking`).
- **Leave over rest-day working is free, whatever kind** (owner, 10 Nov 2026) · **Trigger:** payroll
  charging leave over a rest-day Training, Meeting or Spare record. Only a recorded swap on a rest day
  costs (VAL-AL-001; `isContractedWorkOverride`). An ABSENCE over such a day is left for Change a Shift,
  except where the work earned a day in lieu.
- **The roster upload offers next week from Thursday** (owner, 10 Nov 2026) · **Trigger:** the roster
  office changing its release day (`defaultWeekEnding`, `roster-alignment.js`; KNOWN_LIMITATIONS.md →
  "The sheet's own week is checked only where its heading can be read").
- **A roster import never pre-ticks 25 or 26 December** (owner, 10 Nov 2026; `isChristmasClosureDate`).
- **When every Monday-to-Saturday cell of an imported row is unread, its Sunday is unread too** (default,
  10 Nov 2026) · **Trigger:** KNOWN_LIMITATIONS.md → "Worth watching on a live Dispatch import".
- **The leave panel labels a balance it has not checked yet** (default, 10 Nov 2026): "Saved copy — checking
  for changes…" (`CALENDAR_DATA.md` 18); no age limit, no date.
- **Card-title icon tiles — BUILT, THEN REMOVED; a chosen control wears the page's colour instead** (owner,
  3 Nov 2026, v25.16) · **Trigger:** a case for colour the side-by-side screenshots do not already answer.
  The rule: `.claude/rules/css-tokens.md` → "Whatever you have chosen wears the page's colour"
  (`page-identity-parity.test.mjs`).
- **The App Speed card answers live questions only** (owner, 25 Oct 2026) · **Trigger:** a new latency
  question needing a reading the card no longer takes — rebuild that instrument, its writes and its card
  block in one release. Write-only telemetry is not kept. The connection class, which every key carried
  and nothing read, gave its slot to the KIND OF DEVICE on 19 Dec 2026 (`deviceClass`) — read by the card's
  "By device" rows, for a platform question the owner serves both phones equally on.
- **The documents keep their stored permanent link as a FALLBACK** (owner, 7 Oct 2026) · **Trigger:** a
  leaked document link, or `getDocumentUrl` failures making the fallback the usual path. The 15-minute
  signed link is what a member normally opens; EXC-007 stays open. Operations → Document links rotates
  every link (run 27 Nov 2026) and keeps the fallback.
- **Shared office PCs are not treated as a shared-browser risk** (owner fact, 7 Oct and 27 Nov 2026) ·
  **Trigger:** a shared Windows login, a kiosk profile, or two people on one browser profile. Each colleague
  has their own Windows login on the ~5 station PCs, so no design may cite "a shared station PC" as a
  reason on its own.
- **Year to Date figures that do not fit the tax code are NOT used** (owner, 15 Nov 2026; extended to
  figures UNDER the code, 21 Nov 2026; K codes stay over-only). Rule: `.claude/rules/paycalc.md` invariant 18.
- **The Pay Calculator's "other payslip adjustment" stays TAXED, and expense refunds stay out of it**
  (owner, 7 Oct 2026).
- **The `push` run being cancelled when the PR run starts — the DESIGN is right, the RACE is OPEN** (9 Sep
  2026). One suite per branch, the `pull_request` run (the merge commit) meant to survive; a wrong-way race
  was observed and is counted by `race-detector.yml` into one issue. The three deterministic options and
  their costs, none taken, and why the key is `head_ref || ref_name`: `e2e.yml`.
- **The Hosting deploy's gate runs as parallel jobs** (owner, 10 Nov 2026; sharded 12 Nov). The deploy needs
  every gate job; `workflow-hygiene.test.mjs` holds every wire; the account is the comment at the top of
  `deploy-hosting.yml`'s `jobs:`. When a half outgrows 40 minutes, shard within the project.
- **Desktop Safari runs nightly, not on every push** (owner, 29 Nov 2026; `webkit-nightly.yml`). The iPhone's
  Safari jobs stay on every push. Cost: a Mac-only fault is found the next morning — except in a test the pull request
  itself changed, which runs in computer Safari before merging (owner, 23 Dec 2026; e2e.yml → `webkit-changed`).
- **A few Safari tests gate the release** (owner, 17 Nov 2026; superseded "WebKit stays OUT of the deploy
  gate"). One job, `safari` in `deploy-hosting.yml`: `e2e/every-page.spec.js` and the signed-in journeys'
  iPhone half. Not a hand-picked list: pages come from `scripts/app-pages.mjs`. **The pull request's Safari
  run does not stand in for it** (owner, 18 Nov 2026) — two independent locks. **Trigger:** this job holding
  releases on false failures, or a need for faster releases.
- **CI made quicker in three ways; the release gate may reuse a pull request's proof — ADOPTED** (owner,
  17 Nov 2026): shards cut by measured `weights`; a documentation-only PR skips the browser jobs; the deploy
  skips its gate only on a byte-identical tree whose PR run passed the same four, failing closed at every
  step. **Declined:** more workers per runner, paid runners, dropping the one retry.
- **The Huddle print notice keeps `:has()` — DECLINED** (external review, 8 Sep 2026); the reasoning is
  beside the rule in `index-loading.css`.
- **Pay-data transfer notice — DISMISSED as drafted** (owner, 31 Jul 2026). **Do not simply re-raise it**: if
  it returns it needs a different shape. Contextual lines answered it instead (owner, 7 Nov 2026).
- **Admin task navigator — BUILT, THEN REMOVED** (owner, Aug 2026: "Feels like clutter"). **The owner has seen
  it working and does not want it.** If the reach is reopened, the cheaper move is the auto-open in
  `applyPermissions` (`admin-app.js`), and it needs the owner to ask. Removing a thing is not finished until
  the space it occupied is closed.
- **Profile photo / avatar — removed** at v12.22. Initials on a stable per-name colour stay
  (`avatarInitials`/`avatarHue`). Restoration spec: `git show 28b217d0:docs/ROADMAP_HISTORY.md` → "Removed features".
- **Cultural calendar — removed** at v13.23. **A restoration must ship a right-to-erasure path for the stored
  preference first** (GDPR special-category data). Spec: the same `git show`.
- **Password security — the original five-stage plan is superseded** by `AUTH_AND_SESSIONS.md` → "Chosen
  passwords"; do not plan from the old text.
- **GDPR:** staff shift data is personal data. If the governance gate is answered "official", controller
  status and retention need documenting.
- **The provisional paint — RETIRED, owner decision, 26 Sep 2026.** It could not win: `getDocsFromCache`
  queues behind Firebase Auth initialisation, which for a stored user IS the round trip it existed to
  overtake, and in one week it shipped two defects. A named boot grants once, after the identity confirms,
  unscoped. **What would reopen it:** only an APP-OWNED snapshot of the member's own roster — which is the
  entry below.
- **The own-roster copy — APPROVED, owner decision, 5 Oct 2026 (v24.59).** *"The roster is not private
  information."* A returning member's own months are kept in plain storage (`calendar-snapshot.js`) and
  painted labelled "Checking for changes…" while the identity is confirmed. It is NOT a grant and never
  touches `rosterOverridesCache` or the knowledge states. Own rows only; deleted on every sign-out, expiry,
  failed grant, access loss and for any other member; 14 days at most. **What would reopen it:** evidence it
  was shown to somebody other than its member.

---

## No build step — the trade, and the two things that would reopen it

**Status:** Standing (CLAUDE.md's "no bundler" rule). The no-build rule buys zero toolchain, direct
debuggability and no build supply chain, and pays in hand-maintained work a bundler would do: the service
worker's hand-kept guide and asset entries, the two-location version bump, the `generate-*` codegen, the CSP
`*-boot.js` shims, the pure-helper splits that keep `firebase-client.js` testable in Node, and the
`normaliseSurname` browser/functions duplication. **The cost side is COUNTED FROM THE FILESYSTEM, never written
down** (`doc-parity.test.mjs`): every written figure once understated it.

**Revisit — do not auto-adopt — when either:**

1. **You want real TypeScript types** in the source (the checker already runs without the emit).
2. **A bug is traced to drift in a hand-maintained list.**

The Calendar's cold parse-and-execute cost (`LATENCY.md` → Phase 3) is a measured input, deliberately NOT a
trigger: the assets are cached and the cost is once per version.

## Comments are stripped as the site is published (owner, 22 Dec 2026)

**Status:** Standing. About two thirds of the app's own download was comments: about 550KB of the 1.1MB a first visit
fetched, and some three of its ten seconds on a slow 4G signal. The Hosting deploy now takes them out of its own
throwaway checkout (`scripts/strip-comments.mjs`), and every browser job in CI does the same first, so the bytes tested
are the bytes published.

**It is not the build step above, and does not reopen it.** The repository still runs as it stands, file for file: no
bundling, renaming, minifying or source maps, and leaving the step out changes only the size. Each script is parsed
before and after and must be the same program, or the release stops. **Weighed and not taken:** a minifier (code nobody could
read in an error report) and moving the reasoning out of the code, which is where an editor needs it. **An Error Log line
number is the PUBLISHED file's**: `node scripts/strip-comments.mjs --line calendar-app.js:120` shows it, run on that
release. The closed Pages mirror still publishes the files whole.

## Version bumping and merging — the incidents behind the rules (moved from CLAUDE.md, 7 Nov 2026)

`CLAUDE.md` → *Version bumping* states each rule with its reason; the incident behind each (v22.29 shipped
twice, the missing v23.22, the 0.10 slip, the two-runs trap, stacked branches, two Playwright runs) is
that record (above) under this heading. **Who uses which phone is an OWNER FACT** (8 Sep 2026): never
inferred from a screenshot, a bug report or one device.

## The dropdowns that stay native (8 Sep 2026, v23.33 — completed and enforced v23.38)

`#monthJumpMonth` / `#monthJumpYear` (on the Calendar and the Links Selector, inside an open lightbox;
short familiar lists) and `#alMember` / `#sickMember` (hidden value holders — enhancing them made a second
operable member picker) stay native. The
EXEMPTION TABLE in `select-sheet-parity.test.mjs` is where the decision is taken. **Trigger:** the month-jump
selects reported as wrong on a phone. **A guard whose
unit is coarser than the thing it guards reports the thing as guarded.**

## Tooltips are removed, not rebuilt (9 Sep 2026, v23.50)

A `title` is a hover tooltip and shows nothing on a touch screen. Those that duplicated an accessible name or
visible text were deleted; those that explained a disabled state became a line in the row. **Not adopted:**
an app-drawn tooltip component — where information matters it belongs in the row, the `?` panel or the day
panel. `native-surface-parity.test.mjs` fails a `title` anywhere served.

## Safari's strong-password button stays (10 Sep 2026, v23.51)

*The OS draws nothing the app can draw* is about **chrome**, not features: the strong-password overlay offers
something the app has no alternative to, so `::-webkit-strong-password-auto-fill-button` is deliberately
left alone. Offering a saved password is the platform's job; repainting the app's field to say so is not.

## The oldest iOS supported is 16.4 (owner, 7 Nov 2026)

Below 16.4 nothing is fixed and no fallback is added (`color-mix()`, `:has()`, `Object.hasOwn` and installed-app
Web Push all need it); anything newer than Safari 16.4 is feature-detected. A report from an older iPhone is
answered with this entry. **Reopen:** a colleague who cannot replace such a phone — an owner conversation.

## The New link pack's PDFs open in the app, drawn by PDF.js (owner, 10 Nov 2026)

On an iPhone installed from the mirror an in-scope PDF opened in the app's window with no way back, so the
pack's PDFs are drawn in a panel with a ✕ (`pdf-viewer.js`, PDF.js vendored, fetched on first open, never
precached).
**The viewer moved to PDF.js 6.5.438, the roster reader's version (owner, 2 Dec 2026)**, from 5.7.284, the
newest release whose legacy build still targeted iOS 16.4. PDF.js 6's legacy build targets Safari 18, so an
iPhone on iOS 16.4–17.3 cannot draw a file here: before the library loads, `libraryCanRun` (`pdf-viewer-core.js`)
checks for what the build calls with no stand-in, and such a phone is told its software is too old and pointed to
"Open the PDF on its own", or to the phone's browser where that link is not offered — never a broken panel. The
rest of the app keeps the 16.4 floor. `useWasm: false` still keeps the CSP narrow (`pdf-viewer.js` header;
`dependency-pin-parity.test.mjs`, which holds the version on its own, not tied to the server's). **Reopen the
viewer:** the pack moving outside every install's scope, or PDF.js proving too heavy for the oldest phones. **The first has happened** (20 Dec
2026, `newlink-pack/` on `myb-roster.firebaseapp.com`): keeping the viewer is the owner's call.

## The Calendar's state: one home per question, in four steps — and what was left on purpose (owner, 10–11 Nov 2026)

The rules each step left are `.claude/rules/calendar.md`, `CALENDAR_DATA.md` 20–21 and the module headers.
**Weighed and NOT done:** the lock card does not listen to the access state; a grant keeps two hooks
(`onGranted`, `onEveryGrant`); the first load still takes a repaint callback per surface; each gate keeps its
READ name; `owed()` stays; three untested guards stay as insurance. **Reopen:** that code being changed for a
reason of its own, when its tests are being rewritten anyway. Not tidiness.

## The 11 November 2026 external review: what was taken up, and what was not (owner, 11 Nov 2026)

Taken up: the signed-in journeys through the real SDK, rules and functions (`npm run test:signed-in`, in the
Hosting gate), the seeded sequence test and the phone checklist. **Not done:** signed-in journeys against
production (a standing credential and test records in the live roster); forcing the back/forward cache (checked
by hand on the phone checklist); a broad rewrite of the large controllers (the size ratchet is the gradual
route). The three standing compromises are as recorded in `AUTH_AND_SESSIONS.md` and KNOWN_LIMITATIONS.md.
**Only the owner can:** run the phone checklists, `npm run test:payslip-local` before a pay change, and confirm
a document opens by its short-lived address.

## A grade has a date: each payslip is priced at the grade held on its days (owner, 13 Nov 2026)

The changeover payslip is priced by days (VAL-PAY-005); the grade history (`roleHistory`) is published in the
world-readable staff file; a member is admitted by the role AT THE TIME and a payslip under a role with no
rates is refused (`.claude/rules/paycalc.md` invariants 13 and 17; `pay-audience.js`; `allowanceRole`).
**Not done:** a "switch?" question, pricing by shifts, splitting a back-pay lump across a change.
**Reopen:** the real payslip pricing the change another way.

## The leave sheet's Undo knows its Save's records by a mark on each one, not by a date (15 Nov 2026)

The Save mints the log's id first and writes it on every record (`uploadId`); an ordinary save drops it, and
the Undo takes back only what still carries it (`al-leave-log.js`). A log from before the mark has no Undo.
Booked leave on a new line marks its own the same way (`leaveMoves`, v30.59).

## Pay's first-visit Settings, and the Railcard's corrections: what moved, and what stayed (15 Nov 2026)

Each line was judged by what a member would stop knowing if it went; four Pay lines moved, none deleted, two
kept. The Railcard boxes open with the rule and their history follows on its own line — not hidden. Held by
`paycalc-copy-parity.test.mjs`, `e2e/paycalc-entries.spec.js` and `guide-sources.test.mjs`. When the Railcard boxes'
history lines may go is open in ROADMAP.md.

## The January carry-back covers January 2026 too (15 Nov 2026)

A January leave day may come out of the previous year's allowance from January 2026 on (`LEAVE_YEAR_FROM`,
`leave-year.js`). The cap reads the app's own 2025 figures, so it is only as good as the 2025 leave recorded.
Held by `leave-year.test.mjs`, `al-entitlement.test.mjs`, `e2e/admin-leave-booking.spec.js`. The Annual Leave sheet
card asks it of each January day it adds.

## The Calendar keeps a month somebody moved to for half an hour, then opens on today (owner, 15 Nov 2026)

The month is stored with the time and kept for half an hour (`BROWSED_MONTH_KEPT_MS`, `calendar-state.js`),
months ahead included (18 Nov 2026); a page out of sight stores nothing; Admin's Calendar pill names its date
in the link (`?date=`). **Reopen:** the owner finding half an hour too short or too long — one constant.

## The Boxing Day day in lieu goes into the next year's allowance (owner, 15 Nov 2026)

**Amended 25 Nov 2026: it is SPENT WHERE IT IS NEEDED** — leave from 27 December the year's own allowance
cannot cover uses it in that year, and otherwise it is in the next year's, to 31 December. Nothing is asked or
stored (`boxingDayLieuYear`, `al-entitlement.js`; `allowanceForBoxingDay`, `boxingDayLieuDays`,
`christmas-leave.js`). A Dispatcher earns it exactly as a CEA or CES (29 Nov 2026). Held by
`christmas-leave.test.mjs` and `calendar-al-lightbox.test.mjs`.

## A Dispatcher's allowance is the clerks' sheet's figure (owner, 29 Nov 2026)

No day in lieu is counted for each bank holiday a Dispatcher works: the allowance is 22 (or a joining year's
`proRatedAL`) plus the days in lieu the clerks credit (`lieuDays`, `al-contract.js`; AL_WORKBOOK.md §9, §10 Q4).

## Allowances from the clerks' sheet (owner, 30 Nov 2026)

Allowance figures come from the clerks' workbook through Operations → Annual Leave sheet into `alAllowances`,
read ahead of the code's (`al-contract.js` header); not set where the year holds a worked Boxing Day's day in
lieu until AL_WORKBOOK.md §10 Q13 is answered. `lieuDays` and `proRatedAL` stay as the fallback. **The fallback
is never silent**: a failed or unanswered read draws the code's figure and SAYS so, a booking warns rather than
passes, and a figure a failed refresh leaves is the sheet's as LAST CHECKED (`allowanceFiguresState`,
`admin-override-store.js`).

## The Pay page's second notice: estimate last year's Holiday Pay Premium before January (owner, 16 Nov 2026)

`hpp_2526`, 16 Nov 2026 to 15 Jan 2027, **re-posted 23 Dec 2026** (owner; twice that day, the second time revised) and **24 Dec** (redrawn: a payslip with the line to find; the Christmas message was offered again with it) on a new flag for everybody with a 2025/26 payslip, to
send those with a rough estimate back to take last January's premium out of it. Run 1 was only for a member with a 2025/26
payslip and no figure of their own (`premiumStillToEstimate`), a calendar fill included (18 Nov). Since 23 Dec 2026 (owner) the card asks for the premium that
makes it high, the one already paid inside that year's pay, and takes it out: the app cannot know it, but the payslip says it.

## The guides read at the app's sizes, on screen only — and the rest of the 16 November consistency check (owner, 16 Nov 2026)

The five guides read on the app's three steps (14 / 13 / 12px) in one `@media screen` block; paper keeps its
own sizes. Checked and kept: the Calendar's phone header, the guides' two greys, the two overlay styles, Pay's
10px small print. Held by `e2e/guides.spec.js` (`KEEPS_ITS_OWN_SIZE`).

## Christmas Day and Boxing Day are never spare days (owner, 19 Nov 2026)

A pattern SPARE on 25 or 26 December is a REST DAY (`isChristmasLeaveDay`); a Spare turn cannot be recorded
there in any year (`checkDayRules`; the import's `christmas-spare`); a Spare saved there before is not drawn
(`isOverrideDisplaySuppressed`, whose `christmasDay` input every caller must pass) but Admin still draws it so it
can be removed. Held by `christmas-leave.test.mjs` and the roster-cell, upload and Admin tests.

## An "Other staff" login: the staff PIN's view under a person's own name (owner, 23 Nov 2026)

A grade ("Other Staff") for people with no roster and no rights: a **plain member** account, not a new claim
tier — what it takes away is the client's page policy (`otherStaff` in `PAGE_POLICIES`) and one drawer gate,
UX rather than a boundary, and it need not be one. **Not chosen:** a `viewer` claim with its own rules.

## The staff PIN retired (owner, 23 Nov 2026)

The shared PIN was a barrier, not authentication; everyone signs in by name, and an Other Staff login gives the
PIN's old view. **Three releases — client, server, cleanup — never one push** (RECOVERY_RUNBOOK.md →
"Tightening a read rule — the order"); all three shipped, the last on 27 Nov 2026. **Not chosen:** keeping the
PIN on Trains alone, or removing everything in one release. The release-by-release record is
in git (above); the manual steps: OPERATIONS_RARE.md → "The staff PIN (retired)".

## What ROADMAP_HISTORY.md held that still binds (25 Nov 2026)

Its last text is `git show 28b217d0:docs/ROADMAP_HISTORY.md`. The decisions with no other home:

- **FIP faceted filtering — WON'T DO**: every tag is a sourced factual claim. Reopen on evidence that staff ask
  property questions of the page.
- **Bottom navigation bar — do not revisit**, unless a page arrives that does not fit the drawer.
- **Glanceable summary strip — held back**: revisit inside the controls card if staff want the glance.
- **Calendar cell type hierarchy — held back.** **The date number is decided** (`index-layouts.css` cites this); a
  revisit compares both sizes in real use, and considers 16px/600.
- **Dropped:** a Huddle history viewer; a global smooth scroll. The sub-44px `.roster-tick` stays (a mouse-driven
  surface).
- **The service worker: ONE for all pages** (`.claude/rules/pwa.md`).
- **Load speed — measured, and deliberately not done:** lazy-loading the Firebase SDK off the Calendar's first
  paint (only if a cold-load profile shows the SDK dominating, on its own branch with real-device checks);
  lazy-importing Firebase in `nav-panel.js` on its own is worth zero; lazy-loading Operations' card imports is
  declined. Measure a cold load in a private window: the installed app hides the cost.
- **Usage analytics are first-party, in Firestore** — **never Google or Firebase Analytics**. Counts are per
  account-device, a trend and not a headcount.
- **Splitting `roster-data.js` — REVERSED** (owner, 18 Dec 2026): tooling now carries its Jul 2026 cost
  (generated SW list and preloads, no re-exports, `module-namespace-parity`).
- **Refactors refused:** the CommonJS/ES-module duplication; a "Phase 10" removing the duplicate post-login
  `ensureNamedSession`; the remaining `@type {any}` casts (a `@typedef` pass of its own).
- **Freezing Calendar and Team View aesthetics — DECLINED** (owner, 19 Sep 2026). **A Huddle's TEXT is
  confidential** (7 Sep 2026): the three documents need a sign-in.
- **A running footer on printed guides — WON'T DO, on evidence**; rendering is the check.

## The new CEA link: what the December 2026 plan settled (owner, Aug–Nov 2026)

What is open is `ROADMAP.md` → The new CEA link; the rules are `docs/links-26/RULES.md`; link design
now happens in the `Linksdesigner` repository. "Dec 26" means the December 2026 TIMETABLE CHANGE, not 26 December.

**Who leads (owner, 4 Nov 2026).** The RMT rep leads the roster change and makes the final call on which
proposal goes forward; the developer built the tool and the pack. **What colleagues read is deliberately vague
about this process: do not carry it into the page or the pack** (`newlink-config.js` header;
`newlink-config.test.mjs`, `e2e/newlink.spec.js`).

**CEA headcount is driven by posts, not trains**: the measured service is EVIDENCE beside the cover, never a
target. **The staffed window** is `DEFAULT_WINDOW` (`docs/links-26/maths/link-designer-window.js`); **no duty runs past 23:25 on a
Sunday**, so the later Sunday movements are a neutral fact, never a finding. **The staffing requirement** comes
from the December 2026 staffing, not denser lines.
**Not built: an automatic optimiser.** The full record is in git (above).

## The annual leave uploader: a session makes the file, the app checks, adds and removes (owner, 14 Nov 2026; removal 29 Nov 2026)

What is open — Phase 3 — is `ROADMAP.md` → Annual Leave uploader; each rule's reason is in the modules'
headers (`al-leave-file.js`, `scripts/make-leave-file.mjs`, `al-leave-compare.js`, `al-leave-plan.js`,
`al-leave-log.js`, `al-leave-save.js`, `operations-al-sheet.js`, `operations-al-save.js`); the procedure is
OPERATIONS_REFERENCE.md → "Checking the clerks' leave sheet against the app".

**The phases:** 0 the format module, script and privacy guards; 1 the check; 2a the log's rules,
backend-first; 2b the Save, receipt and Undo; 3 (not built) ticked conflicts, Sunday corrections and the roster
review naming workbook leave.

**The shape: an *anti-corruption layer*** — a session does all the judgement on the workbook; the app does all
the writing, from a file strict enough to refuse anything that does not fit. Not chosen: the app reading the
`.xlsx`, or a model reading it. One format module serves both stages.

**The owner's decisions** (code comments cite them by number): 1 the check first; 2 **the name map is carried
in the leave file**, never committed; 3 **the workbook is the highest authority** (29 Nov 2026) — a Save also
removes leave the sheet lacks; 4 **the clerks' copy may be 14 days old** (`LEAVE_FILE_MAX_AGE_DAYS`) — older,
the check shows and the Save refuses; 5 leavers' past leave is skipped; 6 **a hand-edited file is refused** by
its seal; 7 upload whenever a copy comes; 8 the roster review's preference is decided with Phase 3. It has its
own card on Operations.

**Asked, per day, never silently** (29–30 Nov 2026): sheet leave over an absence or a timed shift; app-only leave
over a swapped day. **Neither question is asked of a record newer than the sheet.** **RDW, an Other day or a
Spare turn is never overwritten by an upload** — that would remove evidence of pay. **It does not:** change an
allowance outside the stored figures, write the override's `note`, add a new `source` value, write for leavers
or managers, or guess a name, a date or a year.

## The installed app stays signed in (owner, 26 Nov 2026)

In the app installed on a phone a session renews on each open once the server has vouched within the hour
(`renewWhenServerVouches`, `session.js`; AUTH_AND_SESSIONS.md 2); a browser tab or desktop keeps the fixed 60
days (owner's choice). The set-password step asks on an ordinary open as well (`password-force.js`).
**Rejected:** renewing everywhere; a shorter session for everybody.

## No password check before admin actions (owner, 27 Nov 2026)

Declined: the phone's own lock is the control for an unattended phone, and a lost one is wiped remotely. Not to
be re-proposed on the same argument. If ever reopened, AUTH_AND_SESSIONS.md 16 holds the one rule: the server
reads the token's `auth_time`, never a client timer.

## The Links Selector puts a proposal on dates (owner, 27 Nov 2026)

The New CEA Link page shows proposals as WEEK NUMBERS so one is never read as a roster
(`newlink-boundary.test.mjs`); the Links Selector shows dates on purpose, made unmistakable — its own name and
colour, "A proposal, not your roster" on every month and day panel, and nothing recorded drawn ("Leave out").
Audience: New CEA Link's, through `PAGE_POLICIES.selector` (`auth-policy.js`); the switch it had, `CONFIG.LINKS_SELECTOR_OPEN`, was retired on 19 Dec 2026. Built from the Calendar's cell builders and swipe, never
`buildCalendarContainer` (`links-selector-render.js`); the rotation is `links-selector-core.js`. The two pages
lead to each other; the other views (Year, With mine) open only from a tab or an address,
never remembered; "Your roster today" reads the base roster only, no Firestore.

## The vote's result: Balanced V6 is the new CEA link (8 Dec 2026)

`CHOSEN` switched both pages through one function, `chosenProposal` (owner, 6 Dec 2026): **New CEA Link —
the winner leads** (its weeks first; the other two kept as the record) and **the Links
Selector — the winner only** (no picker, no Compare all; a link naming another opens the winner, said).
**No push** (owner). The Calendar, Team Week and
Pay draw today's link until the rotation is on the roster (`ROADMAP.md`).

**The page is now the guide to it** (owner, 22 Dec 2026). Built to compare three,
it made a colleague read past two they will never work. The comparison, and the other two's weeks and
files, are kept whole in one folded card.

## Leave on a rest day: a warning on one day, skipped in a range, counted from the roster (owner, 30 Nov 2026)

1. **The range card skips rest days, and asks nothing** (`skipRestDays`, `admin-al.js`).
2. **The week grid warns, and an accepted warning counts** — "Use a leave day" writes `replacedType: 'shift'`;
   unaccepted, Save refuses the day (`restDayLeaveDates`, `al-swapped-days.js`; `admin-week-collect.js`).
3. **The roster's leave on a rest day is leave**, except 25 and 26 December; a later upload printing a rest day
   there removes it ("Back to normal").
4. **The later upload wins** (`importReplacedType`, `roster-import-save.js`); a hand-made record is still evidence.

What a day COSTS is still read from the record (`consumesEntitlement`); no record was migrated. The leave sheet
uploader keeps its question (`swapDecisionDates`).

## The Calendar's offline cache survives a sign-out (owner, 16 Dec 2026)

A sign-out deletes the session and the member's own stored copy (`clearSession`, `session.js`), and nothing
else: the Firestore cache (`persistentLocalCache`, `firebase-client.js`) and the record of months read whole
(`myb_cal_whole_months`) stay. **The protection for the next person at the device is the access gate**
(`CALENDAR_DATA.md` 3 — no read, the device's cache included, before Calendar access), not a wipe. Two code
comments that said "a sign-out clears the cache" were wrong and are corrected. **Weighed and NOT done:**
clearing the Firestore cache on sign-out (the SDK's clear-persistence call) — the station PCs have a Windows login each (above), so a personal
phone lent to a colleague is the only shared case, and a wipe would cost every returning member their
offline first paint. **Reopen:** a shared login or profile, or a second reader of that cache that does not go
through the gate. With it, the fallback that read a device with NO whole-month record as holding every month
was retired (data audit O2): such a device now draws "Couldn't check" offline until its first whole read.

## The Trains page retired (owner, 20 Dec 2026)

The page answered from Chiltern's printed timetables, and the usage report showed it little used for a great deal of
code (about 5% of the app's code and tests) and a re-import of Chiltern's books every spring and autumn. Four websites
in the drawer (`NAV_TRAVEL_SITES`, nav-destinations.js) replaced it: they see delays, cancellations and today's
platforms, which no timetable can, and nobody here keeps them. On 21 Dec 2026 the section became **Travel**, with
National Rail's Disruptions and TfL Line Status added (owner): Chiltern's own disruption page lists Chiltern alone, so
National Rail's, which lists every operator, is the one linked. Each opens in a new tab and is counted on the
tap (`train-*` in `pvCountIds()`). `trains.html` stays as a redirect stub to the Calendar, as `overtime.html` does, and
firebase.json 301s it; old `counts.trains` page views stay as history. The page's own decisions (who it was for, the
leaf-fall margin, its grid's buttons) went with it: `git log -- trains.html`. The Link Designer followed it
three days later (below).

## The Link Designer page removed (owner, 23 Dec 2026)

Agreed for February and brought forward by the owner on four conditions, all checked first: the work is archived,
Balanced V6 can still go into the roster, New CEA Link and the Links Selector do not change, and the new home can create
and compare designs.

- **Why it could go:** no member of staff had been able to open it since 27 November, the designs came from sessions and
  scripts rather than the page, and one app change in six had to edit it.
- **Where it is now:** link design is the public repository `Garethdavidmiller/Linksdesigner`. The page's code, tests,
  rules and reference are whole in its `record/roster-app/page/`; the last commit here that ran it is `45c27b4d3`.
- **What stayed, and why:** the three proposals, with the day names and shift kinds the two staff pages read them by, are
  `newlink-proposals.js`. The maths `docs/links-26/tooling` runs on is `docs/links-26/maths`, and goes when that folder does.
- **The addresses:** `link-designer.html` is a redirect stub to the Calendar, as `trains.html` is. The Operations reports keep its
  past visits under an "(archived)" name.
- **The saved designs were not touched.** Operations → Saved link designs downloads all of them. The database rules, the
  designer permission and the data wait for the owner: ROADMAP.md → "Link Designer: close the back end".
- **Not chosen:** leaving it until February (the cost ran on for no gain once the archive was proved), or keeping the page
  without its tests (code nobody tests is worse than none). Nor an app of its own for the page (20,500 shared lines to
  copy), or a folder here for link design (tied to this app's tests).

## Releases stay as frequent as they are (owner, 23 Dec 2026)

An outside review, and a session since, advised batching releases, as each one updates every device. **Declined.**
What softens a release stays: the reload waits until the page is hidden, and "After a release" on App Speed times it. Do not re-propose.

## "Fill from calendar": five behaviours that stay (owner, 22 Dec 2026)

The Pay review asked; the owner's answer to all five was "stay as is". Do not re-raise them as faults.

- With the recorded changes unread, **Replace** replaces nothing, and says so (v30.53).
- On complete data, Replace clears typed Boxing Day hours and a Sunday the calendar does not hold.
- A suggestion the member emptied comes back gold on the next visit.
- A longer turn on a worked weekday is suggested as overtime.
- A shift is priced wholly on the day it starts.

## Choices once filed as limitations (moved from KNOWN_LIMITATIONS.md, 19 and 24 Dec 2026)

- **Two card-collapse systems — owner decision.** The Pay Calculator's cards animate open (`.collapsible-body`, a
  `max-height` reveal); the other pages' shared `.card-collapsible-body` is instant. Converging either way costs
  something (the reveal eases wrongly on short cards; an instant Pay loses a nicety on the page used most). **Left
  as-is until somebody decides; never converged in a silent sweep.**
- **Team View summary chips — declined.** A strip of per-week counts ("Working 10 · AL 2 · RDW 1"): the grid is for
  individual planning and already reads at a glance. **Reopen:** a specific operational use from the owner.
- **Shift DURATION in the day panel — declined.** "9 hours" under `07:00–16:00`: the app has no paid-hours model
  (breaks are not in the data), so the only figure is the clock difference, which a member would read as paid.
  It is not hard (`admin-shift-rules.js` computes lengths), which is why it is written down. **Reopen:** a real
  paid-duration rule in the data.
- **Operations reads both reports on every visit — not pursued (18 Dec 2026).** Usage and App Speed are read when the page
  opens, whichever card the admin came for; the month's speed record is the largest document it reads. It also fills their
  folded rows' chips. Reading each on first open was tried and backed out (11 Dec 2026): it works, and loses the chips. A small summary
  document beside the speed record would close it, for a new write path, a rules change and a backend-first release — too much for a page only the admin opens.
- **`calendar-app.js` and `admin-app.js` have no unit tests.** They are what remains once the pure logic is
  extracted, so a unit harness would mock the whole page. Their seams are tested in the browser instead:
  `personalActionsAllowed` at its call site (`e2e/calendar-day-detail.spec.js`), `_syncMemberFor`
  (`e2e/admin-leave-booking.spec.js`), and every page calling `initErrorReporter`, `recordUsage` and `recordPageLatency`
  inside its auth barrier (`page-contract-parity.test.mjs`) — before an identity each is refused in silence, and the Error Log then
  looks healthy *because* it is broken.
- **A back-pay lump on a payslip with no hours is left out of "This tax year so far" — judged correct.** The payslip is
  listed under "Not entered yet", lump and all, while the result card shows the lump. Counting the lump alone would make
  "N of M entered" and the money disagree. The HPP lump behaves the same (`paycalc-year-summary.test.mjs`).
