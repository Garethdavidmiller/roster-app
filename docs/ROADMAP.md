# Marylebone Roster — Product Roadmap

*Last updated: December 2026 — v31.40 · Updated every 0.10 version*

**What should we build next, why, and what has to be true before we do it?** That is the only
question this file answers. Open decisions stay here, in `NOW`: "you need to decide X" is roadmap.

| Not here | Its home |
|---|---|
| "We decided X": features declined, choices recorded so they are not re-argued | **`DECISIONS.md`** |
| What was built, removed, or tried and reverted | git (the retired archive's last text: `git show 28b217d0:docs/ROADMAP_HISTORY.md`) |
| Work with a deadline whether or not anyone plans it | **`MAINTENANCE_CALENDAR.md`** |
| How something is built | CLAUDE.md, `.claude/rules/*` and each module's header |

If something below has become history, **move it — do not copy it**: two live copies of a plan drift.

---

## How to read an entry

Every real item answers the same questions. Where an answer is "none" or "unknown", it says so —
that is information, not an omission.

| Field | Means |
|---|---|
| **Status** | Idea · Conditional · Planned · Committed · Blocked |
| **Why** | The user problem. If there isn't one, it is an Idea at best |
| **Trigger** | What has to happen before work starts. "Someone asks" is a valid trigger |
| **Blocker** | The missing fact, input or decision |
| **Owner** | Who can say yes. Often not the developer |
| **Success** | How we would know it worked |
| **Review** | A date. "No work before then" is the default |
| **Evidence** | For anything asserting a business, payroll or railway rule — see below |

### Evidence class — required on operational rules

Adopted after the v19.94 review, where the Link Designer (since removed) printed a hard limit in red on a sheet for an
assessing manager, sourced to a conversation. **Code can be mathematically perfect while its premise
is wrong**, and no amount of unit testing detects that.

| Class | Meaning |
|---|---|
| **A** | Authoritative external — legislation, ORR, RDG/RST, HMRC |
| **B** | Controlled internal — a current Chiltern policy, agreement or payroll circular |
| **C** | Owner-confirmed operational practice |
| **D** | Working assumption |

**Anything rendered to a manager as "must be met", or to staff as a rule they could be refused
travel or pay by, requires A or B.** C and D may inform a tool; they may not be printed as a
requirement. The 13-day limit would have been flagged as *hard limit → evidence C* and failed
this gate before it was coded, which is stronger than adding another test after the fact.

---

## ⚖️ THE GOVERNANCE GATE — is this app officially sanctioned by Chiltern?

**Status:** Blocked on a Chiltern decision · **Owner:** Gareth + Chiltern management · **Review:** no date set — and it should have one

The largest single question in the roadmap: it decides whether several features below should exist
**at all**, not how they should be built. Until it is answered, the answer is assumed to be "informal staff utility".

**If Marylebone Roster remains an informal staff utility** — the position today — then it must not become
the authoritative system for annual-leave approval, payroll, mandatory safety decisions, or official
staffing approval. It may *assist* all of those. That is the current boundary, and it is why the
pay calculator is an estimator, and why a link design is reported against a limit, never approved.

**If Chiltern adopts it formally**, then a body of work starts that is currently in nobody's plan: a
named system owner, business continuity if the owner is unavailable, the data controller/processor
position, a retention policy, access reviews, authorised sources for every business rule, a support
expectation, and change approval. Several of those are obligations rather than features.

**Practical consequence right now:** three items below are blocked on *governance*, not on
engineering. Recording that honestly is the point — "depends on approval workflows" made Formal AL
look like a technical dependency when it is not.

**And one item exists only on the far side of it.** If Chiltern adopts the app formally, the right
authentication end-state is **Microsoft / Entra ID work-account SSO** — the company then owns
joiners, leavers, password and MFA policy, account disablement and identity verification, and the
app consumes an identity and maps it to its own roles, which it already does cleanly via claims.
That is a better end-state than maintaining a staff authentication system indefinitely, and it
would supersede most of the Track C work left in `SECURITY_RELEASE_PLAN.md`. It is not a plan and needs no work: it depends
entirely on Chiltern IT registering the application, which is this gate. Recorded so that nobody builds toward it.

---

## NOW — committed, or actively being decided

### The new CEA link — from January 2027
**Status:** Committed · **Owner:** S. Silva, the RMT rep, who leads the change (owner, 4 Nov 2026) · **Settled so far:** `DECISIONS.md` → The new CEA link

**The link starts in January 2027, not with the timetable** (owner, 2 Nov 2026: the timetable changes on 13 December,
the link follows, and today's link carries on until then; 8 Nov 2026: the day is not yet known). It is for everyone on the
normal CEA contract; those on a CEA bilingual contract keep their own links (owner, 8 Nov 2026). It is 26 weeks with five cover weeks
(`docs/links-26/RULES.md`), and the vote chose **Balanced V6**. The New CEA Link page (`newlink.html`) is the guide to it since
22 Dec 2026, to everyone on the normal CEA contract and the managers. The **Links Selector** (`links-selector.html`) draws the
new link as the Calendar's months from a chosen start line, for the same audience (`PAGE_POLICIES.selector`, `auth-policy.js`).

**What remains is decisions, not code:**

- **The Links Selector's start day**, set with the link's (`START_DAY`, provisionally 17 January 2027). **No permanent
  way to the Selector from the Calendar's own screen** (owner, 28 Nov 2026).
- **Moving everyone onto it** — the start day and who starts on which week, then each normal-contract CEA's
  `rosterChanges` — live before the first roster upload for the week the link starts. The 26 weeks are in the app already, as the
  roster type `cea2027`, with nobody on it (NEW_LINK_START.md → "When the new link starts").
- **The run cap's weight** — a shorter longest run against fewer full weekends off, a question for the
  room, and for the next link.
- Smaller, with no trigger yet: nobody has said whether other grades cover the 05:55
  first departure and the post-midnight last trains, which would settle whether those ends are gaps.

### The design (Satin) — one thing owed
**Status:** Committed — live on every page since v29.17; the previous design's last machinery went on 23 Dec 2026 (owner) and
is kept at the tag `legacy-design-final` · **Owner:** the owner

Its rules are `design/satin/SATIN_DESIGN_LANGUAGE.md`; §13 lists what is not designed yet. **Still owed: a read-through with a
screen reader** on an iPhone: Safari's engine runs its tests in CI, but nobody has heard it.

### Track E — the authentication decision
**Status:** Conditional — E3 as designed is an owner decision · **Owner:** Gareth · **Design and status of record:** `SECURITY_RELEASE_PLAN.md` → Track E and its row

The staff PIN is gone and everyone signs in under their own name (DECISIONS.md → "The staff PIN retired"). What is still open is
E3 as designed: its soft posture and the rules beyond it (`SECURITY_RELEASE_PLAN.md` → E3). Take it with the E3 measurement
criteria **pre-registered** — `SECURITY_RELEASE_PLAN.md` → "What to measure — and pre-register" requires the thresholds to be
written down before telemetry starts, so they cannot be chosen after seeing the numbers.

### The Railcard guide's history lines (OWNER DECISION)
**Status:** Blocked on an owner decision · **Owner:** Gareth · **Review:** none set

When its boxes may drop the lines that say what changed: DECISIONS.md → "Pay's first-visit Settings, and the Railcard's corrections".

### Passwords — reset your own, and no more surname passwords (Tracks C6, C5 and C2)
**Status:** Planned (owner, 26 Dec 2026) · **Owner:** Gareth · **Blocker:** two weeks' use for step 2, a way to send
email for step 3 · **Design and status of record:** `SECURITY_RELEASE_PLAN.md` → Track C and its rows

**Why:** a forgotten password waits for the admin, whose reset makes the surname work again, and a surname is easy to guess.

1. **A one-time code (C6).** Built: the admin gives it and the member sets their own password with it. The old reset stays as the
   second choice while the codes are tested, then goes.
2. **Retire the surname (C5).** “We will test the codes for two weeks and then retire surname passwords” (owner, 26 Dec 2026). A new
   starter then begins with a code. Irreversible, so the switch waits for the owner's yes: `SECURITY_RELEASE_PLAN.md` → C5.
3. **Reset it yourself by email (C2).** To a work email the member has proved is theirs; the app cannot send email today.

**Success:** no surname signs anybody in, and somebody who forgets at 04:30 gets back in without waiting for the admin.

### The old web address — closes on 31 December 2026
**Status:** Committed (owner, 26 Dec 2026) · **Owner:** Gareth · **Steps:** OPERATIONS_RARE.md → "The Pages mirror"

The GitHub Pages mirror has been closed since 17 December: it only sends people on, and lets anybody with Pay figures there save
them. Remind anyone who has some before it goes. Files and folders (below) waits for it.

### Two security jobs only the owner can do
**Status:** Blocked on the owner · **Owner:** Gareth · **Trigger:** none; at the owner's convenience

- **Only `main` may deploy (A7).** Today a workflow on any branch could: RECOVERY_RUNBOOK.md → "Tightening it".
- **Anonymous sign-in and client sign-up off**, in the Firebase console. Tidying, not a hole: nothing uses either and the rules
  refuse both. KNOWN_LIMITATIONS.md → "The member claim".

---

## NEXT — likely, but a trigger is required

### Travel links — easier to find
**Status:** Idea · **Owner:** Gareth · **Trigger:** six weeks of tap counts (Operations → Usage) · **Review:** early February 2027

**Shipped 21 Dec 2026:** 🚆 Travel on the Calendar's bar, and one row in the menu on every page, both opening the
Travel sheet (`travel-sheet.js`). What is left, each decided on the counts:
1. **Trim.** Signal Map is on trial: unused, it goes. The Board, Journey Planner and Disruptions are one site, whose
   own bar links the three (owner's screenshot, 21 Dec 2026), so the least-used of them is the next to go.
2. **Never show a site inside the app in a frame**: the sites refuse it, and our CSP would loosen. A site opens OVER the
   app (on Android a browser tab with its own ✕), so its bar and ours are never on one screen.
3. **Android shortcuts**: long-press the installed app's icon for Disruptions or the Board (manifest `shortcuts`,
   through a counted in-app address). Not on iPhone.
4. **Live status on the row** — "Bakerloo: Good service" — from TfL's open data first; National Rail's needs a
   registered feed and a server function. A new outside service: discuss first (CSP, offline).

**Success:** more taps a month on the links than under the menu alone.

### Track D — App Check, monitor mode
**Status:** Blocked on an owner decision — deferred, not closed · **Owner:** Gareth · **Status of record:** `SECURITY_RELEASE_PLAN.md`

D1 is monitor-only and therefore low-risk: it characterises legitimate traffic before anything is
enforced. D2 (enforce) must not start until D1 has run long enough to know what normal looks like.

### Dispatcher pay calculator support
**Status:** Blocked · **Owner:** Chiltern payroll (via Gareth) · **Evidence required:** class B

Add Dispatcher pay rates to `GRADES` in `paycalc-calc.js`, and let `gradeForRole` (`roster-data.js`)
return a grade for a Dispatcher — it refuses one today — so Dispatcher staff can use the calculator.
**Blocked on** confirmed Dispatcher hourly rate, contracted hours and pension contribution. **Do not
add placeholder rates** — the calculator must be accurate or it misleads staff about their pay.
Until then a Dispatcher who opens the calculator is told exactly that — not covered yet, and added once
Dispatcher rates are confirmed (`paycalc-role-card.js`, v25.50) — so the change that adds the rates
retires that card's Dispatcher wording in the same commit.

### Plain-English education pass — HPP, back pay, FIP cards and coupons
**Status:** Committed direction, the first subject shipped · **Owner:** Gareth · **Trigger:** the owner picks the
next subject · **Success:** a colleague who does not know the term can find, understand and use the
feature from the app alone, without asking anyone

**Why.** Colleagues report not understanding what HPP is, how back pay works, or how to use FIP cards
and coupons (owner, 3 Sep 2026). The app has the facts — a Pay Calculator that models both
entitlements, a FIP guide checked country by country — and still the people it is for cannot always
use them. That is an education problem, not a features problem, and it is the challenge this app
has to rise to better. The standard is written down in CLAUDE.md → *"Plain English that TEACHES"*.

**Shape, so the first pass does not become a rewrite.** Start where people already are, not in a
new page: the card header, the row hint, the `?` panel — *name → one sentence → where you see it
in the real world*. Check the "new member, nothing entered yet" cohort on every subject, because
prompts gated on stored data never reach them (the HPP banner is the worked example). Judge by
asking two colleagues to do the task from the app alone, never by page height or word count. Cut
decisions, not explanations.

**Subject 1 — Sunday vs Rest Day Working — has shipped** (`paycalc-copy-parity.test.mjs` pins the
distinction; the story is in git), and it settled what the pass actually does:
**carry the fact to the point of use; do not write it again somewhere new.** The Pay Calculator
Guide already had the fact, stated perfectly, and it did not help, because a guide has to be OPENED
and the member was reading the form. **The roster's own words have a glossary** (`glossary.js`),
reached from the drawer and from the foot of any `?` panel that uses one — the point of use, as this item asks.

**Method, per surface.** Read it as a first-time colleague and answer: what terminology does this
screen assume · what important thing can only be found by somebody who already knows its name · what
is the collapsed/header copy teaching · is every acronym expanded on first meaningful use · does the
screen say what / why / what next · can the task be finished without opening a guide, and if a guide
is opened, can somebody with zero prior knowledge build the mental model there. Score **usability**
and **learnability** separately (CLAUDE.md → *"Plain English that TEACHES"*); they are different
numbers and this app needs both.

**Subjects 2 to 4 have shipped** (25 and 26 Dec 2026): a FIP coupon, with all five guides read as a newcomer
(`.claude/rules/guide-pages.md`), then Admin and Settings (`.claude/rules/staff-copy.md`), then the Railcard Guide.

**Next: the owner picks.** HPP and back pay teach in place, so only a colleague's report reopens them.

### Booked leave when a link changes (Balanced V6)
**Status:** Conditional — built, and used once the moves are in the roster · **Owner:** Gareth · **Trigger:** the new link's start day and each colleague's starting line

Leave is booked against today's line, so a new line moves the rest days under it. Measured on the first
2027 leave sheet over all 26 starting lines: about one booked day in four becomes a rest
day, and more than half of the holidays gain a working day nobody booked.

Operations → Booked leave on a new line puts it right one person at a time (`NEW_LINK_START.md` → Booked leave
on a new line). Decided (owner, 22 Dec 2026): a holiday stays off as a whole at the new line's cost, once Resources
agree (quota slots); a day that becomes rest comes back; a rest day just outside a holiday is only pointed out. A day they
mean to work can be left as it is (owner, 23 Dec 2026).

### Annual Leave uploader — Phase 3, corrections
**Status:** Conditional — Phases 0–2 built (v26.11 and v26.13): the card checks, and adds the leave the app is missing for each person the admin confirms, with undo, a receipt and a log · **Owner:** Gareth · **Trigger:** the owner has used the Save and decides · **Decisions:** `DECISIONS.md` → The annual leave uploader

Operations → Annual Leave sheet adds what the sheet has and the app lacks, counts leave already
booked on a rest day the admin answers "swapped", writes leave over an absence or a timed shift the
admin answers was leave, and removes leave the app holds that the sheet lacks
where the sheet could have held it — asking first for leave recorded over a swapped or changed day
(decision 3, since 29 Nov 2026), and sets a person's allowance where the sheet's differs (v27.67,
`alAllowances`). Every other difference is put
right by hand in Admin (OPERATIONS_REFERENCE.md → "Checking the clerks' leave sheet against the app"). Stopping after Phase 2 is a real option: after the first catch-up
most copies change a handful of days, which Admin's leave card handles well by hand. **Phase 3, if it
comes**, has three parts, each bound by a rule found while planning it:

- **Ticked conflicts** — a correction replaced with leave, keeping `replacedType` so a swapped-in day
  still costs a day. (An Absent day and a timed shift are asked about per day already, above.)
- **Sunday corrections follow the range card's rule, never the clerks' tags.** Group the days a Save
  writes into blocks (`mergeBookedPeriods`), correct only the worked Sundays inside them, and keep each
  correction in its leave's batch (`chunkByWrites`'s `keepWithPrevious`): a standalone correction would
  silently erase a worked Sunday (`admin-overrides.js`), and the shared server timestamp is how a later
  period delete finds the booking's edge Sunday (`computePeriodDeleteIds`). Tags are evidence beside a
  Sunday, never acted on alone; a past correction also takes that Sunday out of the Pay Calculator's
  "Fill from calendar".
- **The roster review afterwards.** Uploaded leave is a manual record, so a later roster PDF that
  disagrees is a CONFLICT that defaults to keeping the leave — stale workbook leave would beat a newer
  published roster. Defaulting to the roster for workbook days, named from the upload log, changes the
  roster import's contract (`.claude/rules/roster-import.md`): owner decision 8, taken when Phase 3
  comes. A `source` value of its own for uploaded leave can be revisited then too.

---

## LATER — conditional; no work before the trigger

### Link Designer: delete what it saved
**Status:** Blocked on the owner · **Owner:** Gareth · **Trigger:** none; at the owner’s convenience

The card, the two collections' rules and the `linksDesigner` permission went on 24 December 2026, on the owner's word. Nothing
in the app can read what is left: in the Firebase console → Firestore, delete the retired `linkDesigns` and `linkTargetSets`. Then this
entry goes.

### The bilingual link (CEA BL) — the beginnings of a change
**Status:** Idea — a discussion draft of 27 Nov 2026, nothing decided · **Owner:** Gareth · **Trigger:** an option is chosen ·
**Evidence:** C · **The draft:** the `Linksdesigner` repository, `links/bilingual-6/`

**Why:** the bilingual contract is being phased out, with no new ones, so its link could be shorter: 6 lines where today's has 8.
Three options are drawn. Each keeps 4 days and 35 hours every week, but works one Sunday in three where today's works one in four.

**If one is chosen**, it goes in as the new CEA link does, as a roster type of its own with dated moves, never by editing
`bilingualRoster` (NEW_LINK_START.md → "When the new link starts"). The 34 days' leave belongs to the contract, not the line.

### Four small ideas from the link design move
**Status:** Idea · **Owner:** Gareth · **Trigger:** none; each waits for somebody to want it

- **A date on every pause:** after 60 days a paused feature comes back, moves out or goes.
- **Judge the other links** — CES and Dispatcher — for rest and fatigue, as a new CEA design is. The bilingual draft judges its own.
- **How is the link doing?** Six months in, what Balanced V6 promised against how it went: totals only, never by name.
- **Keep the timetable files** the train figures came from, so the next timetable is measured, not typed.

What link design itself still has open is on the `Linksdesigner` repository's first page.

### Files and folders — the app in a folder of its own
**Status:** Planned (owner, 23 Dec 2026) · **Owner:** Gareth · **Trigger:** Balanced V6 is on the roster, and GitHub Pages is off
(steps 1 and 3) · **Review:** 31 March 2027

The names are right (a prefix like `paycalc-` does a folder's job, and `FILE_INDEX.md` routes); the top folder is not: over 400
files, nearly all the app's, among the tools and settings. In order, each its own release:

1. **The app in `app/`**, and `hosting.public` pointed at it. Today everything is published unless `firebase.json`'s `ignore`
   list names it, so a new private file could go public by mistake; then only what is inside is. No web address changes and
   the app's own imports stand; the paths in tests, scripts, workflows and `.claude/rules` globs move. After Pages, which
   publishes from the top folder.
2. **`docs/links-26` to the Link Designer's repository** — 38 MB of the 97 (owner, 22 Dec 2026), with `docs/links-bilingual`,
   whose tooling reads its `maths/`.
3. **The Calendar's `index-*.css` files take the `calendar-` prefix** its code has. With step 1.

**Not a folder per page:** well over a thousand imports would change, for nothing a member of staff would see.

### Calendar export — WebCal subscription
**Status:** Conditional · **Trigger:** at least a few staff ask · **Effort:** small-to-medium (not "~1 day")

Staff subscribe to a URL; their phone calendar (Google, Apple, Outlook) polls it automatically and
shows shifts as events, kept up to date as overrides change.

**Why not a static .ics download:** a one-off export becomes stale the moment any override is
recorded, and re-importing creates duplicate events in most calendar apps. A static export of the
base cycle only avoids that but omits the things most worth having (RDW, AL, swaps). Considered and
rejected.

**The approach:** a Cloud Function returns a fresh `.ics` built from base roster + current Firestore
overrides for one member on every request. New override types appear without any change to the
subscription.

> **⚠️ SECURITY DESIGN — settle this before writing any code.**
> **A short-lived token is the wrong
> shape for WebCal.** Calendar clients poll the same URL unattended for months; when the token
> expires the calendar does not prompt anyone — it silently stops updating, which is worse than not
> having the feature, because the member keeps trusting a stale roster.
>
> A WebCal URL **is a bearer credential**, unavoidably: Apple/Google/Outlook are not going to
> perform a Firebase sign-in. Design for that rather than around it —
> `/calendar-feed/<opaque-random-token>.ics`, where the token is high-entropy, **not derived from
> the member name**, individually scoped, revocable and regeneratable, stored server-side as a
> **hash**, and rate-limited. A "Reset calendar link" control invalidates the previous one.
>
> The effort estimate moves with it: token lifecycle, revocation, `.ics` escaping, timezone/BST
> handling, override deletion, calendar-client compatibility, privacy and tests are the work — the
> feed generation is the easy part.

### BRASS top-ups in the Pay Calculator
**Status:** Conditional · **Trigger:** one real payslip carrying a BRASS deduction, read for its SHAPE (BRASS_PLAN.md → Part 2, Q1) · **Blocker:** whether BRASS lowers NI, which only that payslip can settle · **Owner:** Gareth · **Plan:** `BRASS_PLAN.md`

**Why:** a member paying BRASS (the Railways Pension Scheme's AVC top-up) sees a take-home figure that
disagrees with their payslip. The chosen shape is one optional Settings-card field, blank and invisible
for everybody who does not pay it. Nothing ships until Q1 is answered, because it decides which of the
two wirings is right; the HR questions (Q2) shape the copy and defaults. **Success:** a member paying
BRASS sets the figure once, and every period agrees with the payslip.

### The payslip check — the phases after the first
**Status:** Conditional · **Owner:** Gareth · **Trigger:** each phase names its own

**Why:** colleagues find the company's payslip confusing: it is not written for somebody new to it. **The check itself is built** (v31.24,
owner, 26 Dec 2026): the Pay Calculator says what each line of the payslip should be, and the member answers Same or Different down to
the line that differs (`paycalc-check.js`), in the words of whichever of the two payslips is theirs. Five fixes followed before January's
payslip (owner, 27 Dec 2026), and this order for the rest, first to last:

| Phase | What it adds | Waits for |
|---|---|---|
| **1 — it remembers** | what is to be asked about is kept with its payslip already; the NEXT payslip's check asks whether it was put right. Without it, January's missing hours paid in February look like a mistake in February's | nothing. **Ready by 6 Feb 2027**, the cut-off of the payslip that would pay them. Not "a month of use": nothing counts use |
| **2 — it reads itself** | the member opens their payslip PDF in the app, which answers the lines it can read and asks only about the rest. A new line is read by its own name. Lines that don't add up to its own total are refused, never guessed. Colleagues can get theirs as a PDF on their phone | the owner's yes to what it means for privacy (read on the phone, nothing sent, nothing kept but the figures it keeps now), then a trial on both kinds of payslip |
| **3 — the missing lines** | a CES payslip's, and a Postgraduate Loan's: "a line that isn't here" until seen, never a guessed name. Phase 2 answers most. Annual leave has none: it is inside `Basic Pay` (owner) | the NAME of a line, which a CES colleague can say. Seen so far: `.claude/rules/paycalc.md` → Payslip line names |
| **4 — "What's this line?"** | an example payslip in the Pay Calculator Guide: tap a line to read what it is, why it is there and which box it goes in. Nothing is added to the Pay page | phase 3's names |

**Success:** somebody who has never understood their payslip can match every line of it.

### Team Week and the roster import read the dated grade
**Status:** Conditional · **Trigger:** a promotion that cannot be released between two roster uploads

A grade has a date since v25.99 (`roleHistory`, `roster-roles.js`), but only the Pay Calculator and the
leave allowance (`allowanceRole`, `al-contract.js`) read it. The roster import's name lists and Team
Week's grade tabs read `role`, the grade NOW, which is why a promotion is released between the last
upload under the old grade and the first under the new one (OPERATIONS_REFERENCE.md → "A member
changes grade"). Reading the grade on each week's own dates would lift that rule. **Success:** a promotion released on any day imports the weeks either side of it.

### Daily operations view
**Status:** Conditional · **Trigger:** supervisors say the week view is insufficient

A single-day column showing who is working, spare or on AL, with a cover-status summary. **Partially
addressed already:** Team Week View shows the whole team by week, which may be enough. No new data needed.

### Dark mode (toggleable)
**Status:** Idea, prototyped 23 December 2026 · **Trigger:** the owner says go, after asking a few people on earlies and nights whether they would use it · **Owner:** Gareth · **Review:** February 2027 · **No work before the trigger**

**Why:** staff check shifts at 04:30, in bed or on a dark platform. And Samsung Internet can force a rough dark mode of
its own, which only a real one could answer (KNOWN_LIMITATIONS.md → "Samsung Internet’s Dark mode").

**What the prototype showed** (three passes over 66 screens, phone and computer; nothing merged):
- **The design holds.** Words too faint to read: 1,017, then 209, then none of about 7,600 on a phone, or of about 8,500 on a computer.
- **Light need not change.** About 1,290 declarations in 43 stylesheets write white or navy directly. Rewritten by job (paper,
  wash, ink, action, page ground), 64 of 65 screens were pixel-identical; the other does not match itself between runs.
- **Not proved:** a real phone, iOS 16.4, the document viewers, the first paint.

**The rules of the dark design**, for the Satin guide if it is built: the nearer, the lighter (a shadow barely shows) · a day is a tile, every
kind at one lightness and only the hue differing, Night the darkest · chosen is lit, with dark words · the main button is a
brighter blue, because navy vanishes on navy · a tint mixes into near-black grey, never into navy, where orange turns to
mud · gold still means today and "you are here".

| Stage | What | If it stops here |
|---|---|---|
| 1 | Colours by job, one release, no visible change; a test refuses a bare white or navy | Kept: it is tidier |
| 2 | The dark palette (about 4 KB gzipped) behind a switch only the admin sees; loading sheet, status bar, viewer frames | Remove the switch |
| 3 | A week on the owner's phone: an early, a late, bright and dim light | Remove dark, keep 1 |
| 4 | Settings → Appearance: Light (the default), Dark, Match my phone; per device; one notice; the contrast checks run in both | Hide the choice |
| 5 | A month later, count the devices using it, with no names. **Success:** at least one in ten; under that, it goes | Keep 1 |

**Never a silent `prefers-color-scheme` switch.** Print, PDFs, emails and the documents themselves stay light. The choice must be read before
the first paint, by a small classic script, because the CSP refuses inline ones. **For good, it costs** a second check of
every new screen. **Pictures, the full plan and the prototype's files** (the owner's private page): https://claude.ai/artifact/SjXJP7GYDx3F7rG8XQ46Ks

### Approval workflows (shift swaps)
**Status:** Conditional · **Trigger:** demonstrated request volume · **Also gated by:** the governance gate

**Overtime availability came out of this entry** and was archived on 4 December 2026 (`docs/archive/README.md`). It was a
declaration, not a request, so it cleared the governance gate this entry still waits on.

What remains here is the genuinely approval-shaped case — **shift swaps**: staff submit a request, a
supervisor approves or declines, and the outcome is recorded. The current auth model is sufficient
for submitting; a supervisor UI would be needed.

**The real question is still whether the volume exists.** If swaps are currently handled by direct
conversation in small numbers, a formal workflow adds process without adding value. And an approval the company
does not recognise is a worse outcome than no approval.

### Notifications for approval/assignment events
**Status:** Conditional · **Depends on:** approval workflows above

The push infrastructure exists; extending it to new event types is a small lift once there are
events to send. Any new type must follow `.claude/rules/notifications.md` — and use
`sendTargetedPush`, not `fanOutPush`, if it names or concerns one person.

### Native app
**Status:** Conditional · **Do not build speculatively.** The PWA works well for the current use case.

**Only pursue if one of these is true:**
- iOS push notification delivery is unacceptably unreliable in real use
- Chiltern IT require app store distribution via MDM
- PWA limitations are genuinely felt by users

**Technology choice is deliberately deferred.** "Only the UI layer needs rewriting" is too confident
for a decision that may not be revisited for years, and understates the work: a native version also
touches the
authentication lifecycle, notifications, deep links, offline state, local persistence, app updates,
distribution, MDM, platform permissions and possibly Firestore behaviour. **Re-evaluate React
Native, native platform development and the then-current alternatives if the trigger is ever
reached** — a 2026 implementation preference must not become a 2028 architectural requirement.
Distribution costs an Apple Developer account ($99/year) and Google Play ($25) whatever is chosen.

### Build tooling — trigger-based; no action currently
**Status:** Conditional · **Do nothing until a trigger occurs**

**Current state:** no bundler or build step. What you write is what loads, less its comments. What would reopen that,
and what would not (load time on staff phones, lazy-loading modules), is `DECISIONS.md` → "No build step" and → "What
ROADMAP_HISTORY.md held that still binds".

**The constraint it would remove:** `roster-data.js` is a browser ES module and `functions/index.js` is Node CommonJS,
and the two cannot import from each other, so what both sides need is written twice. Most visibly the roster's names and
roles, which is managed: `npm run generate:copies` writes the server's copy, and CI fails on a stale one.

**If the time comes: Vite.** Minimal config, native ES modules, good Firebase/PWA plugin support,
output close to what you write today. The workflow change is `npm run build` before the Hosting
deploy, pointing at `dist/`. Cloud Functions stay separate.

---

## DO NOT BUILD UNTIL — governance, not engineering

### Formal AL management as an approval system
**Blocked on:** explicit Chiltern agreement that Marylebone Roster is authorised to record official leave
decisions. **Not** on approval workflows.

Chiltern has an official HR system for leave. Building a parallel approval process risks conflict
between the two, and a member could reasonably believe leave was booked when it was not. The app's AL
booking is and must remain **informational** — a record of what you have taken, not a decision — until
that agreement exists.

### Formal shift-swap approval
Same reasoning, same gate.

### The app as the authoritative source for payroll or mandatory safety decisions
The pay calculator is an **estimator** and says so. That is correct as it stands for an informal
utility, and would need the governance gate answered before it changed.

---

## WATCH — no work, just monitoring

| Watch | Because | Where |
|---|---|---|
| `npm audit --omit=dev` in `functions/` | The weekly `functions-audit.yml` fails only on a high or critical finding (`scripts/audit-functions-deps.sh`), and its root-tree job is report-only, so moderate drift does **not** fail CI — it is caught only by looking | `SECURITY_RELEASE_PLAN.md` → A1 |
| App Speed card — the **Usable** milestone | The first figure that describes what a member actually waits for. The two older milestones cannot: "First appears" is the splash painting, and "Code loaded" fires while the Calendar can still be blank. Watch this one, not those | Operations → App Speed |
| App Speed card — **Own roster** (`rosterSnapshot`) | Whether a returning member's open now SHOWS a roster well inside a second. The own-roster copy (`CALENDAR_DATA.md` 17) is the identity round trip's answer, and this milestone measures it directly; the decision record is `DECISIONS.md` → "The own-roster copy" | Operations → App Speed |

---

## Where everything else lives

`ARCHITECTURE.md` is the index: which document is authoritative for each subject.
