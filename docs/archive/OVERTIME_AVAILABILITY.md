# Overtime Availability — feature design

*Not version-stamped; not a runtime asset. Archived: nothing here describes the app as it is.*

## ARCHIVED (owner, 4 December 2026)

The page was paused from 1 November 2026 and archived on 4 December 2026 (v28.16). Everything below is the
design as it stood, kept so the feature can come back.

**What is still running.** One scheduled Cloud Function, `purgeExpiredOvertimeWindows`
(`functions/overtime-purge.js`, moved verbatim from the endpoints file), so the answers the beta stored still
delete themselves 91 days after their week's Saturday ([Retention](#retention)). The last should go by about
mid-March 2027; then the purge, its export in `functions/index.js` and its test go too
(`docs/MAINTENANCE_CALENDAR.md`). No Firestore rule matches `overtimeWindows` any more, so no client can read
or write it, the admin and managers included.

**The last commit that held it all is `974c517c`** (v28.14). The archive itself is ONE commit on `main` (v28.16,
squash-merged), and the way back is its reverse — it restores the files, the wiring, the tests and the generated
copies together, and takes the redirect stub at `overtime.html` back out:

    git revert --no-commit "$(git log --diff-filter=D -1 --format=%H origin/main -- overtime-app.js)"

Where later work has moved the code around it, that conflicts: settle each conflict towards the restored
feature. Then, in the same change:

- **Delete the purge's interim home.** The revert brings the purge back inside `functions/overtime.js` and
  `purgeArmedAt` inside `functions/overtime-core.js`, so remove `functions/overtime-purge.js` and its two lines
  in `functions/index.js`, or the function is defined twice. Move its tests in `test/index-endpoints.test.mjs`
  ("WHAT AN ARMED RUN DOES") back beside the endpoint suite, or keep them pointing at the restored module.
- **Run the generators**: `npm run generate:copies`, `generate:file-index` and `generate:roster-members`.
- **Then the whole suite**, the rules emulator (`npm run test:rules`) and the e2e spec, which runs in the
  `chromium-paused` project while the page is switched off (`playwright.config.mjs`), before anything is
  switched on. [Deploy ordering](#deploy-ordering--including-the-release-that-switches-it-back-on)
  below still applies: the rules first, in their own push.

Kept on purpose while it is archived, because the page used them and a restore needs them: `page-start.js`'s
`inPlace` context, `recordLatency: false` and `beforeSignInAgain`; `isFetchAborted` (`fetch-timeout.js`); and
`londonTimestamp` / `londonOffsetMinutes` (`functions/london-clock.js`). Do not prune them as dead code while
this note stands. The longer it stays archived, the more the code around it will have moved, so expect to adapt
it rather than paste it back.

---

**PAUSED (owner, 1 Nov 2026).** Nobody can open it, the admin included, and nothing runs but the
retention purge. Everything below is the design it returns with; [Paused](#paused-owner-nov-2026) says what is off and how to switch it back on.

Staff declare, per day, when they are available for overtime in a future roster week. A reviewer
(Manager or Master Admin) reads the answers by day and plans cover from them.

**This is the authoritative contract for Overtime Availability.** Other documents link here rather than restating
participant, deadline, revision or retention rules — those rules exist in one place on purpose, and a second copy is
the defect, not the convenience.

This file holds only what no module header owns — the decisions that span client, server, rules and
release. Everything else is routed the usual way:

| What | Where |
|---|---|
| Every RULE — clock, milestones, phases, participant selection, schema, concurrency | `functions/overtime-core.js` (header + `overtime-core.test.mjs`) |
| The seven endpoints (five HTTP + two daily schedules), auth, transactions, batches | `functions/overtime.js` |
| The Europe/London offset every deadline rests on | `functions/london-clock.js` |
| Words, London time formatting, derived history | `overtime-format.js` · where the week stands, in the member's terms: `overtime-phase.js` |
| Submit disposition and the other client deadline decisions | `overtime-clock.js` |
| The page: access gate, tabs, the paused note | `overtime-app.js` |
| The member's seven-day form | `overtime-form.js` · one day's answer: `overtime-answer.js` · the Sunday-release request: `overtime-sunday-release.js` · roster context: `overtime-roster.js` |
| The reviewer's side: planning horizon, week selection, creation preview and confirm bar | `overtime-review-controller.js` |
| The reviewer's by-day workspace | `overtime-manager.js` |
| Server calls, timeout budgets, corrected clock | `overtime-data.js` |
| Storage shape and read permissions | `firestore.rules` → `overtimeWindows` |

---

## Paused (owner, Nov 2026)

Owner, 1 Nov 2026: the manager who proposed Overtime has gone on a year's secondment, so it is not going into
operation now — "I love our design, but need to retire it from the app and yet somehow keep the code and ideas
ready to be returned should it be needed." It is paused with ONE switch rather than removed, because a feature taken
out of an app moving this fast rarely goes back in cleanly a year later. Left in, with its tests running, every
change to the code it shares (the menu, sign-in, the rules, the service worker) has to keep it working.

**The switch is `CONFIG.OVERTIME_ENABLED` in `roster-data.js`, now `false`.** With it off:

| Where | What happens |
|---|---|
| Every menu | No ⏱️ Overtime pill, for anyone: `canOpenOvertime` (`auth-policy.js`) is false while `overtimeEnabled()` is |
| `overtime.html` | A calm "paused" note, to everyone, signed in or out. No sign-in is offered and nothing is queried |
| Cloud Functions | `functions/index.js` exports only `purgeExpiredOvertimeWindows`, read from the generated `overtimeEnabled` in `functions/roster-members.json`. The five endpoints and the daily creator are therefore not deployed — the deploy runs `--force`, so the pause release removed them from production — and no week is made, nobody is asked, nothing is sent |
| Data | The purge keeps running, armed from 1 Dec 2026 (Retention, below), so the weeks already made, and anything entered in them, delete themselves 91 days after their Saturday. The last goes by about mid-March 2027 |
| Tests | All of them still run. The browser suites switch it back on through the `__E2E.overtimeEnabled` seam, so they keep driving the real page; the paused page has tests of its own. `functions-surface.test.mjs` pins both deploy surfaces |

**To bring it back:**
1. Set `OVERTIME_ENABLED: true` in `roster-data.js`, and run `npm run generate:roster-members` **in the same commit** —
   the server reads the generated copy, so an un-regenerated switch is a page whose every call 404s.
2. Bump and release as usual. The deploy re-creates the five endpoints and the 05:00 creator; the creator makes the
   five-week horizon (`PLANNING_WEEKS`) on its first morning.
3. Decide the audience: the beta list (`CONFIG.OVERTIME_BETA`, regenerated the same way) or the full launch
   (`currentAudience()` in `functions/overtime.js`). Until then only the admin is asked, as before the pause.
4. Read this document's Invariants again before changing anything, and re-check the timetable against the roster
   office's current week — it was designed in August 2026.

A monthly reminder that this code exists was set up with the pause (owner request), so it is not forgotten.

---

## Invariants

The short list, for someone about to change something. Each states WHAT must hold; the WHY is in the
module beside the code.

| # | Invariant | Where it lives |
|---|---|---|
| 1 | **No response and not available are different answers.** No view may merge them, and an empty section still renders its heading — a hidden "No response" makes *nobody outstanding* look exactly like a section that failed to draw. | `overtime-manager.js` |
| 2 | **An unanswered day stays unanswered.** No default, no copy-last-week, no inferring from the roster. | `overtime-form.js` · `overtime-answer.js` (a Sunday-release request on an unanswered day leaves it unanswered: `{ releaseRequested: true }` with no mode, which `dayUnfinished` still counts) |
| 3 | **The client never refuses a submission near a deadline.** Inside the grace band it sends and lets the server decide — a client that refuses has denied somebody who was in time. | `overtime-clock.js` (`submitDisposition`) |
| 4 | **A timed-out write goes into RECONCILIATION, never reported as failed.** Aborting stops us waiting; it does not stop the server writing. `clientMutationId` is generated in one place so no call site can forget it. | `overtime-form.js` · `overtime-data.js` |
| 5 | **The participant snapshot is frozen at creation.** Its one exception is a leaver: a flag, never a delete, refused on a closed week, idempotent both ways (a second withdrawal must not re-stamp `withdrawnAt`, which restore is decided from), and removing the flag rather than writing `withdrawn: false` — because `where('withdrawn','==',true)` never matches a missing field. Creation uses `create`, not `set`, so a second concurrent creator cannot overwrite a frozen population. | `functions/overtime.js` (`withdrawOvertimeParticipant`) |
| 6 | **Identity is always `memberNameFromClaims(decoded)` — never `decoded.name` alone, never the request body.** | `functions/overtime.js` |
| 7 | **Deadlines are stored, never recomputed.** A window keeps the timetable it ran under; `policyVersion` records which. | `functions/overtime-core.js` |
| 8 | **`initialRevision` and `lateInitial` are derived, never stored.** A stored summary is a second answer that can disagree with the history it summarises — and it exists twice, so it may not drift. | `overtime-format.js` · `overtime-parity.test.mjs` |
| 9 | **Retention is filtered in the endpoints, not in the rules.** Rules are not filters: a `resource.data` condition fails the whole query rather than dropping a row, so one expired document would blank a reviewer's workspace. | `functions/overtime.js` |
| 10 | **The purge deletes bottom-up, parent LAST.** Firestore does not cascade, and a parent deleted alone orphans its tree permanently. | `functions/overtime.js` (`purgeExpiredOvertimeWindows`) |
| 11 | **Never name an internal document in staff-facing copy.** "The draft roster" is the roster office's artefact; to staff "the roster" is the one released on the Thursday. Reviewer surfaces may name it freely. | `overtime-format.js` |
| 12 | **A withdrawn member is withdrawn on BOTH sides.** `getMyOvertimeState` omits the window and `submitOvertimeAvailability` refuses with its own code (`withdrawn`, distinct from `not-a-participant` — one was never asked, the other was and has been stood down). Hiding the window is the courtesy; refusing the write is the half that matters, because a page opened before the withdrawal still has the form and the button. **The refusal is decided INSIDE the submission transaction** — a check before it cannot see a withdrawal that lands in between. | `functions/overtime.js` |
| 13 | **Creation is conditional; the daily top-up is not.** "Nothing due" is the NORMAL state — the horizon is pre-created — so an early return on it would run the top-up only on the one day a week a new week enters the horizon, and a member invited on any other day would have no form on any already-open week until then. | `functions/overtime.js` (`autoCreateOvertimeWindows`) |
| 14 | **A release request is a REQUEST, on CONTRACTED work, and it grants nothing.** `releaseRequested` asks the roster team to take the member off a Sunday they are rostered to. It writes no override, changes no roster and consumes no annual leave — Sundays stay uncontracted for leave. No surface may word it as granted, and it must never be merged with the day's overtime answer, which is about different work entirely. | `functions/overtime-core.js` (`REQUEST_DAY_FIELDS`; refused on any day but a Sunday — the server checks the calendar, never the roster) · `overtime-answer.js` (the request survives every mode change and the bulk fill, and answers nothing itself) |

Reviewing is not participating — that one is an authorisation rule and lives in
`AUTH_AND_SESSIONS.md` invariant 14, with the rest of the claim model.

---

## The one catastrophic failure, and the thing that guards it

A weekly-window system fails silently before any document exists: **nobody creates the window.** Then
there are no participants, so nobody is outstanding, so no reminder can fire, and staff see nothing
at all. "No window" is indistinguishable from "no overtime needed this week", and a clerk plans a
roster from a page that is quietly empty.

The planning horizon is the answer. `getOvertimeManagerOverview` computes its week rows **from the
calendar**, not from Firestore, then marks which of them have windows — so a missing week is a row
that says *Opens automatically overnight* (or, once overdue, *Did not open overnight · create it
here* — or, for a week past the roster's last year (`CONFIG.MAX_YEAR`), which nothing can create until
it is raised, *Cannot open · past the end of the app's roster · tell the admin*) rather than a row that
is absent. A missed week keeps its row until its
Saturday has passed, and the card's collapsed chip counts what is *missing* ("2 without a form"),
never what exists.

Anything that makes those rows less prominent makes the feature less safe.

## The member surface's wording grammar

Four rules, from a sweep after the owner reported the area "messy and inconsistent". Keep to them
when adding copy:

1. **A week is named once per surface.** The heading names it ("Week ending Saturday 29 August
   2026"); the span beneath locates it ("Sun 23 – Sat 29 Aug"). Never label the span "Roster
   week …" — that restates the heading it sits under.
2. **Two deadlines, and each keeps its name.** The FIRST is when answers are DUE: "Answers due
   <deadline>", and "Answers were due <deadline>" once it has passed. The FINAL one is when the form
   CLOSES: a row in the member's list of weeks says "Closes <deadline>" or "Closed <deadline>", and
   so does the reviewer's horizon. The member's form head names both, because they are different
   boundaries (`deadlineLines`, `overtime-phase.js`): "Answers due …" and "Changes close …"; a closed
   form says "Closed …", and a form that opened after its first deadline names only "Answer by …".
3. **Every green pill completes "Available …"** — All day · Before 07:00 · After 15:00 · Before &
   after duty · Custom times — and "Not available" stands apart as the charcoal answer. The
   recorded CHIP keeps the full form ("Available all day"): chips stand alone on the reviewer's
   list; buttons sit in a radiogroup already labelled "Availability on <day>".
4. **Each fact is stated once, in one phrasing.** The card hint says who the form tells and the
   explainer says it books nothing — one job each, where they used to circle the same relationship. The privacy line uses the ? panel's
   exact phrasing ("Managers and the admin can see what you submit"), and the member's row states
   speak one voice: Submitted — you can still change it · Submitted — now final · Not submitted
   yet · Nothing was submitted.


### Two decisions the horizon encodes — settled, not inherited (owner, Aug 2026)

An external review asked that both be approved explicitly rather than acquired by implementation.
Both were, and they are recorded here so the next reader does not re-litigate them.

**Every roster week gets a form, automatically.** The daily scheduler creates the horizon; a Manager's
**Open now** is a recovery action, not the normal route. The choice this makes is that availability is
a *standing weekly process* rather than something requested when needed — which is what the roster
desk actually wants. The consequence to keep in view: there is deliberately no "no form required this
week" concept, so a week with no overtime need still asks and simply collects "not available". If that
ever becomes a nuisance, the answer is that concept, **not** switching the scheduler off — a week
nobody created is the one failure this whole design is built around.

**Three answerable weeks, not six.** Six was the original requirement and the code met it, but it had
somebody in mid-August declaring for a weekend in early October. A declaration that far out is much
likelier to change, so the reach cost response burden and data quality without buying planning value:
the draft and final cycles for a week finish well inside three weeks. `ANSWERABLE_WEEKS` in
`overtime-core.js` is the one number; `PLANNING_WEEKS` derives from it, and the "really answerable at
every hour" test follows the constant rather than being edited to agree with it.

---

## The weekly timetable

Every window is named by its **week-ending Saturday** (`YYYY-MM-DD`), which is also its document id —
so a duplicate window is impossible by construction rather than by a uniqueness check.

| Milestone | Offset from the Saturday | Kind |
|---|---|---|
| Week start (Sunday) | −6 days | calendar date |
| **Initial deadline** | −18 days, 12:00 London | instant |
| Draft roster published | −16 days | calendar date |
| **Final deadline** | −11 days, 12:00 London | instant |
| Final roster published | −9 days | calendar date |
| Retention expiry | +91 days, 00:00 London | instant |

Three phases follow from the two deadlines: `INITIAL_OPEN` → `FINAL_OPEN` → `CLOSED`. Both open
phases accept submissions and amendments; the distinction exists so the reviewer can see who
answered *after* the initial deadline (`lateInitial`) and who *changed* their answer after it
(`changedSinceInitial`).

**Deadlines are stored, never recomputed.** A window created under today's policy keeps the
timetable it ran under even if the offsets change later, and `policyVersion` is stamped beside them
so a future reader can tell which rules produced them. This is why `deriveMilestones` is called once,
at creation, and every later reader uses the stored values.

**Deadline arithmetic has no date library.** `londonTimestamp` (`functions/london-clock.js`) derives
the Europe/London offset with `Intl.DateTimeFormat` + `formatToParts`, read back as if UTC. It is the highest-risk function in the
feature: one hour out either refuses somebody who was in time or accepts somebody who was late.
`overtime-core.test.mjs` pins it either side of both 2026 DST transitions.

---

## The audience is release policy, not an operational choice

`currentAudience()` in `functions/overtime.js` returns `'restricted'` and takes no input. A reviewer
**sees** which audience a window will have — the confirm bar states it and the expected participant
count — and cannot change it.

Widening the beta is a one-word edit there plus a deploy. A window's participant population is frozen
into its `participants` subcollection at creation and is **never rewritten** — including when a second
Create arrives for a week that already exists. A pilot rung slots in as a third value.

**But a frozen population may GROW while its week is still open**, and it has to. "Existing
windows are untouched" was correct in isolation and became wrong the moment creation was automated: the scheduler keeps the whole horizon made in advance, so by the time
anybody is invited, every week they could usefully answer already exists. "Untouched" quietly meant
"an audience change never takes effect". It was reported live — a member added to the beta was told
"no forms are open for you" while the admin's were open, and her first form would have been a week
in October. At full launch the same arithmetic strands the entire roster for the length of the horizon.

The rule that resolves it without weakening the freeze: **you may join a window whose FIRST deadline
you can still meet.**

| Phase | May the population grow? | Why |
|---|---|---|
| `INITIAL_OPEN` (before the first deadline) | **Yes, add-only** | they can genuinely answer on time, so recording them as expected is true |
| `FINAL_OPEN` (between the two deadlines) | **Never** | they can still submit, but not on time — every judgement about them would be false (see below) |
| `CLOSED` / expired | **Never** | they could never have answered — adding them manufactures a permanent false non-responder, which is exactly what the freeze exists to prevent |

**The middle row is the one that is easy to get wrong.** Gating on "still open" is one deadline
too late. A window has two, and the FIRST is the
one every judgement is measured against: `deriveHistory` asks whether anything was accepted before
`initialDeadlineAt`. Add somebody after that and both answers about them are wrong in the same
direction — until they submit they sit under **No response** for a deadline that pre-dated their
invitation, and the moment they submit they are labelled **submitted after the initial deadline**.
Both read as a person who was asked and did not answer in time. They were never asked.

That is not a labelling bug a kinder word would fix; it is the data a clerk uses to decide who is
reliable. The alternative — stamp an `invitedAt` on the participant and teach every history rule to
measure from it — is a second set of late-submission semantics for a case that costs nothing to
avoid. A new participant simply starts from the next week whose first deadline is ahead of them,
which is a slightly later start in exchange for a record that stays true.

Nobody is ever REMOVED, at any phase. `addMissingParticipants` in `functions/overtime.js` is the one
implementation; it runs from two places, and both are tested because they arrive by different routes:
the nightly `autoCreateOvertimeWindows` (unattended, so an invitation takes effect without anyone
remembering) and the `existed` branch of `createOvertimeWindow` (which is what the reviewer's
**Add N** row action calls, for when you have just invited somebody and want to see it work).

The reviewer can SEE the gap because `getOvertimeManagerOverview` returns `canAdd` — **how many people
pressing "Add N" would actually add**. Without it the week looks complete, because everyone *in* it has
answered. It is `null` for a closed or final-phase week, so the row cannot offer an addition the server
would refuse.

**One number, computed server-side, deliberately.** Sending `audienceCount` (the size of the
current audience) and letting the client subtract `expected` went wrong, because those count
different populations, because `expected` is net of withdrawals while `addMissingParticipants` compares the
audience against *every* participant document, withdrawn included. So one use of **Stop asking** gave
that week a permanent "Add 1": pressing it added nobody, reported "Nobody new to add", re-rendered and
offered it again, on every load until the week left `INITIAL_OPEN`. The withdrawal feature changed what
`expected` meant without changing what it was being compared against. Arithmetic that decides whether
to OFFER an action belongs beside the code that PERFORMS it.

The frozen snapshot is also the security model: participation *is* the authorisation. A member who
was not asked cannot submit, and there is no audience field to read at request time that could
disagree with who was actually invited.

`selectParticipants` fails **closed** — a misconfigured audience selects nobody, so
`createOvertimeWindow` refuses with `no-participants` and logs it rather than creating a window that
reads "0 of 0 received", which looks like a completed week.

---

## Identity, naming and the rename route

Every endpoint verifies the ID token with `checkRevoked: true` and takes the member from
`memberNameFromClaims(decoded)` — the `name` claim `setupRosterAuth` sets from the server-owned roster,
believed only on the member's own password account (`functions/member-identity.js`), never `decoded.name`
alone. **A body-supplied
member name is never read.** Master Admin has no override here either: oversight is not permission to
submit somebody else's declaration about their own life.

Documents are **keyed by member name**, matching `overrides` and every other collection in this app.
That makes a rename a data-migration event. The recovery route is the `uid` field: it is `null` at
creation and stamped onto the participant document on that member's first submission, so a renamed
member's historical documents can still be found by the identity that wrote them. Nothing reads it
today — it exists so that a rename is recoverable rather than archaeological.

The population comes from `functions/roster-members.json` (`overtimeRoster`, generated by
`npm run generate:roster-members` — never hand-edited, CI-locked). A new starter is therefore
invisible to this feature until that file is regenerated, exactly as they are to roster import.

**That file states who EXISTS, not who is asked.** It lists every member with their `hidden` and
`managerOnly` flags; `selectParticipants` decides. A generated file cannot express a second
audience, and nobody would think to open it when asking who gets the form.

`selectParticipants` is deliberately **two stages**. Stage 1 is who could ever be asked — on this
week, still here, and **not a manager** — and it binds every audience, including ones not yet
written. Stage 2 is which of those this audience asks: `restricted` (today) the admin plus anyone
named in `CONFIG.OVERTIME_BETA`, `all` (the end state) everybody stage 1 allows.

The beta therefore widens **a name at a time, by invitation**, so a real member's experience can be
watched before every member has it. Stage 1 still binds those names: inviting a manager or a leaver
changes nothing, which is what stops the invitation list becoming a second, unreviewed route into a
population.

**Reaching the page is a separate question from reviewing it.** Gated on the reviewer role alone,
a member the server was already asking would find no link in the drawer and a "not open to everyone
yet" panel if they typed the URL, with their form waiting on the server the whole time. So
`canOpenOvertime` (reviewer **or** invited participant) gates both the nav pill and
`PAGE_POLICIES.overtime`, while `isOvertimeReviewer` still decides who may see anybody else's
declarations — and while the feature is paused, `canOpenOvertime` is false for everyone. **Do not merge the two predicates.** Widening the
reviewer test to make a pill appear is the one edit that turns a testing invitation into access to
colleagues' availability.

**Managers review; they never participate.** The right to see a week's answers comes from the
`manager` claim, not from the participant list, so a manager already sees everything without
appearing in any window. Putting one in adds no access and does add a record that they were
expected to answer — and because the snapshot is frozen, they read as a non-responder for that week
permanently, with no way to correct it. That is why the exclusion is stage 1 rather than a clause
in each branch: the restricted branch selects by ENTITLEMENT, so a manager who also held the admin
entitlement would otherwise slip through.

---

## Overnight duties — the one roster shape the anchored offers cannot describe

Dispatchers are the only grade rostered across midnight (22:00–07:00, 22:30–09:00, and late turns
ending past 00:00). On such a day the duty's `end` is the **next** calendar morning, and two of the
roster-anchored offers are wrong there in different ways: "After {end}" stores a boundary on the
wrong day (hours the member never declared), and "Before & after duty" stores `until > from` —
which `normaliseDay` refuses as `before-after-inverted`, so the button would be an offer that
could never be saved.

The rule (in `modesFor`, `overtime-format.js`): an overnight day offers Not available / All day /
**Before {start}** / Custom. The pre-duty gap is real, so "Before" survives; everything else the
member can say about that day, they say in their own typed times. The server schema is untouched —
`before_after` remains refusable when inverted, which is correct for the same-day case it models.
Do not "fix" this by accepting inverted pairs server-side: an inverted pair from a same-day duty
really is a transposed mistake, and the schema cannot tell the two apart after the fact.

### A day's answer is about a duty STARTING that day (owner, Aug 2026)

Settled in response to an external audit, which found the rule undocumented rather than wrong. The
app has always worked this way — answers are keyed by date, `nextDay` is derived from the two times
rather than asked, and the roster itself anchors every night turn to the day it starts on — but
nothing on either surface said so, and the ambiguity is not academic:

> Friday · available 22:00–02:00 next day
> Saturday · not available

Under the duty-start rule that pair is coherent and complete. Under a pure clock-availability
reading it is a flat contradiction, and a member holding that reading would enter the small hours
twice, on both days, producing a record neither they nor the clerk could act on. The reviewer is
exposed to the same misreading from the other side: seeing the pair as a contradiction and ringing
somebody to resolve one that does not exist.

So it is stated on both surfaces — the member's custom-times hint says the range still
belongs to the day it starts on, and both `?` panels carry the rule in their own voice. **No logic
changed**, and none should: the alternative reading would require a period crossing midnight to
feed into two dates, which is a materially more complicated model for a station where the roster
already anchors overnight turns by start date. If the interpretation is ever revisited, that is the
cost to weigh.

---

## The 12-hour ceiling, and the willingness tick (owner)

Twelve hours is the legal ceiling of a turn, and **it binds every plan whatever a member answers**
(owner, Aug 2026). So it is STATED rather than offered: `.ot-cap-note` reads "A working day is never
planned past 12 hours in total, whatever you answer below." Willingness to work the longest day
allowed is a different question, and it has its own control, because the two dimensions do not
overlap (owner, settled after external review):

| Question | Control | Stored as |
|---|---|---|
| When can you work? | the radio group | `mode` (+ its clock boundaries) |
| Would you work a long day? | an optional tick under it | `fullTwelve: true`, or absent |

Both answers are expressible at once — "before and after my duty, **and** go long if it helps" is
one unambiguous statement. The rules that keep it that way:

- **The tick is withheld on a day whose effective roster already reaches 720 minutes**
  (`offersFullTwelve`, keyed on `rosteredMinutes` from `overtime-roster.js`) — including a 12-hour
  RDW already agreed as extra, because there is nothing left to offer. It needs a POSITIVE fact to
  fire: an unknown day is not "already rostered 12 hours", so the tick shows there. That is the
  direction every unknown resolves on this page — withhold what would ANCHOR to an unverified roster
  (the before/after shortcuts), keep what anchors to nothing (this, all-day, custom). The server
  accepts the flag whatever the roster: the gate is about not asking a pointless question.
- **"Up to" is correct on the tick.** Beside a window it grants PERMISSION for a long duty rather
  than naming a duration.
- **The flag is stored only when true**, so answers written before and after the split stay
  structurally comparable and nothing needs migrating.
- **It is refused beside `unavailable`**, server and client, and the chip never renders that pairing.
- **It survives a change of window but not a change to `unavailable`** — the two answers are
  independent, so moving the window must not silently retract it.
- **`twelve_hours` is retired, not deleted.** It was a mode before the split, and it gave a DURATION
  with no WINDOW, so a clerk could not build a duty from it. Revisions are append-only and immutable,
  so answers stored under it live out their retention window; it stays in the schema, in
  `answerCopy` and in the form's stored-mode fallback. Removing it would make real records unreadable.
- **The both-sides duplicate is folded.** On a normal worked day "Any time around my shift"
  (`all_day`) and "Before & after duty" mean the same thing to a clerk, so `modesFor` offers
  `all_day` only on rest/spare days, overnight duties and unknown rosters. The survivor stores the
  declared clock times, so a later roster change flags the answer stale instead of silently
  re-pointing it — the schema's own philosophy. A saved `all_day` on any day still renders (the form
  re-adds a stored mode).
- **Full multi-select was considered and rejected:** it creates contradiction states the server
  would have to referee, and every stored answer stops being one unambiguous statement — the
  property the whole feature is built on.

**A new answer field ships in TWO pushes**, and anything similar must too: the three deploy
workflows fire in parallel, so a client that gained the field before the server accepted it would
meet `unknown-field` and refuse real submissions for the length of the Functions deploy. The server
accepts it first, inert; the client offers it in the next release.

---

## Restoring is not the mirror of withdrawing

`Stop asking` and `Ask again` look like one control in two directions. They are not, because only
one of them can make the app state something false about a person.

Withdraw somebody BEFORE a week's initial deadline, let the deadline pass, then restore them: they
are now expected for a deadline they were never asked about, so the moment they submit,
`deriveHistory` finds nothing accepted before it and marks them **submitted after initial deadline**.
True of the data, false of the person, on the screen a reviewer uses to judge who is responsive.

**The rule: after the initial deadline, a withdrawal may be undone only if the withdrawal ITSELF
happened after that deadline.** `canRestoreParticipant` in `functions/overtime-core.js`; the client
copy (`canRestoreNow` in `overtime-clock.js`) only decides whether the button is offered.

This is not a new policy — it is the one the app already had, applied to the path that escaped it.
`addMissingParticipants` returns early unless a window is `INITIAL_OPEN`, so a newly eligible member
joins from the following week rather than being added late. Restoring now agrees with adding.

Three details worth keeping:

- **The two "unknown" cases run opposite ways, deliberately.** The server refuses an unreadable
  `withdrawnAt` — it is the protection, and a wrong yes writes a false record. The client offers the
  button when it does not know the deadline, because a wrong no puts a *sentence* on screen
  ("Stopped before the first deadline") explaining a refusal that may not exist, and a false
  explanation is believed where a refused tap merely costs a moment.
- **The gate is per PERSON, not per week.** A realistic week has somebody stood down early and
  somebody stood down yesterday; one answer for both is the bug.
- **The refused row says why.** A button that vanishes for one person and not another reads as a
  rendering fault, and the reviewer's next move is a reload that changes nothing.

---

## Per-day freshness

A submission has ONE `updatedAt`, and the reviewer's rows printed their age from it. So a member who
answered the whole week a fortnight ago and edited only the Saturday this morning had all seven days
reported as declared today — always in the FRESHER direction, which is the one that costs something
when a clerk is arranging short-notice cover.

`dayChangedAt` (in both copies of `deriveHistory`) walks the append-only revisions and records, per
date, the instant that date's answer last actually changed. Derived rather than stored, for the same
reason `initialRevision` and `lateInitial` are: a stored summary is a second answer free to disagree
with the history it summarises. A no-op resubmission is not a change, and neither is a reordered
answer — structural comparison, like `sameAnswer`.

The whole-form receipt stays as it is, and remains the row's fallback: a revision read can fail while
the head is perfectly readable, and a coarse age beats none.

---

## Revisions, and why two of the interesting fields are not stored

A submission is a **head document plus an append-only `revisions` subcollection**, both written in one
transaction so a head can never point at a revision that does not exist.

`initialRevision` and `lateInitial` are **derived** from the revision list against the stored initial
deadline (`deriveHistory`), never stored. A stored copy is a second answer that can disagree with the
revisions it summarises — and the summary is the one a reviewer acts on.

A window that OPENED at or after its initial deadline (created late — the scheduler missed it, or a
reviewer pressed Create on a week whose first deadline had passed) has **no initial boundary**:
nobody could answer before the form existed, so nobody is late against it and nothing has "changed
since" it. The reviewer's read takes the opening instant from the frozen participants'
own `createdAt`; the member's form gets it as `openedAt` and names only the live deadline.

`deriveHistory` is duplicated between `functions/overtime-core.js` (CommonJS) and
`overtime-format.js` (browser ESM), because Cloud Functions cannot import browser ES modules without
a build step. `overtime-parity.test.mjs` holds the two in step, like `surname-parity` and
`payday-cutoff-parity` before it.

---

## Concurrency: why `clientMutationId` exists

Submissions use optimistic concurrency on `ifRevision`. `decideSubmission` checks **no-op before
conflict**, deliberately: an identical retry after a timeout carries a stale `ifRevision`, and
refusing it would tell a member their availability did not save while it sits saved on the server.

The correlation id is generated in `overtime-data.js`, not by any call site, so none can forget it.
**A uid is not enough:** all of a member's devices share one Firebase uid, so uid alone cannot
distinguish this phone's lost request from another tab's. The id is what lets a timed-out client
re-read and recognise its own write — the difference between "your earlier submission did save" and
"a newer version is already saved; we haven't overwritten it".

A conflict is never auto-merged. The saved version is offered for the member to read and accept: an
automatic merge of two declarations about somebody's own availability produces a third that neither
of them made.

---

## Retention

Windows expire 91 days after their week-ending Saturday. **Both read endpoints omit expired windows
themselves**, so what anyone sees never depends on when a purge last ran, and a submission to an
expired window is refused with `no-window`.

It is deliberately *not* a Firestore rule. Rules are not filters: a `resource.data` condition on a
collection read fails the **whole query** rather than dropping a row, so one expired document would
blank a reviewer's entire workspace.

**The purge ARMS ITSELF ON 1 DECEMBER 2026** (owner decision, 19 Sep 2026). `purgeExpiredOvertimeWindows` runs daily at 04:00 Europe/London — an hour before the
creator, so the two never contend — selects every window past its `retentionUntil`, walks it
bottom-up and reports exactly what it would remove. Before the date it reports and deletes nothing;
from the date it deletes. The rule is `purgeArmedAt` in `functions/overtime-core.js`.

**Why a date, and why not the obvious one.** It was built disarmed, behind a boolean somebody would
flip after reading a real dry run, and the owner asked for it armed on 19 Sep 2026. The calendar
refused the straight answer three times over, and each refusal shaped the one above:

- **Flipping it that day would have deleted nothing for 63 days**, because retention is 91 days past
  the week-ending Saturday and the first windows ended 22 Aug — so the earliest expiry is 21 Nov.
  The first deletion would then have happened unattended, two months after anyone thought about it.
- **It would also have retired the evidence gate**, since the only runs that can ever show a real
  window are the ones from 21 Nov onward, and arming turns those into deletions.
- **And arming ON 21 Nov has the same flaw in miniature** — the window expires that morning and
  would be deleted before any run had logged it, which is the reason the whole gate exists.

So the date is **1 Dec**: ten daily runs that name real expired windows and delete nothing, then the
job arms itself. Read one if you want the confirmation the gate was always after — the log is
`[purgeExpiredOvertimeWindows]` — but nothing now depends on anyone remembering to.

**The flag is resolved per invocation, never at module load.** A warm Cloud Function instance
outlives the date, so a value captured at boot would leave an instance started on 30 Nov still
dry-running on 2 Dec, silently, until something cold-started it. Both halves are mutation-tested.

Nothing anybody SEES changes either way, since both read endpoints already omit expired windows.

Two properties the walk depends on. **Firestore does not cascade**: a parent deleted on its own
leaves every participant, submission and revision present, billable and unreachable from any listing
the app performs, which is worse than not purging because the data survives while the system reports
it gone. And the **parent goes last** — an interrupted run then leaves a window that is still
expired, still invisible and still selected tomorrow, where the reverse order would strand the
children with nothing able to find them again. A run clears at most five windows and states in its
log how many it left, because a run that reports only what it did reads as a complete one.

---

## Read permissions

```
match /overtimeWindows/{weekEnding}/{document=**} {
  allow read: if request.auth != null && (
    request.auth.token.admin == true || request.auth.token.manager == true
  );
  allow write: if false;   // Admin SDK only — functions/overtime.js
}
```

Ordinary members get **nothing** from Firestore directly; their whole world arrives through
`getMyOvertimeState`, which resolves participation server-side. Reviewers read the tree directly
because the by-day workspace benefits from it and they are entitled to the data anyway. No client of
any kind may write — every mutation goes through the transactional endpoint.

The page's access gate is a **client courtesy, not the boundary**. It decides what to render so an
ordinary member who types the URL sees a short "not open to everyone yet" panel rather than a blank
page; it stops nobody, and is not relied upon.

---

## Operating it

**Weeks create themselves.** `autoCreateOvertimeWindows` runs daily at 05:00 London and creates
every horizon week that has none. Nobody has to remember anything, and the participant snapshot —
the security model — is frozen at a predictable time each week rather than whenever somebody
happened to press a button.

Daily rather than weekly, because a weekly job that misses its run loses a whole week and the window
may pass its deadline before the next one. Daily is self-healing, and the repeat runs are free: the
work is idempotent, so six of every seven runs read one collection and stop.

**The horizon did not become redundant — it changed job.** It was the safety net under a human; it
is now the monitor over the scheduler. That still works because it is computed from the *calendar*,
not from Firestore, so a week the job failed to create still appears, still says "Did not open
overnight · create it here", and still offers the button.

**Creating a week by hand** is therefore a fallback, not the routine: Overtime → Upcoming weeks →
*Open now*. The confirm bar previews the roster week, the initial deadline, the audience and the
expected participant count — the same server code that will commit it, run with `dryRun: true`, so
the preview cannot drift from the result. Press *Open the form* to commit. The scheduler and the
button call one `createWindow`, so they cannot disagree about what a window is.

Automatic creation was deferred in the original specification and shipped once the owner settled
the question it was waiting on: overtime is needed every week, so a window is needed every week.

**During the window.** Reviewers watch *Who is available* for the selected week: three sections per
day — Available, Not available, **No response** — which must never merge. One person said no; the
other said nothing, and a reviewer who cannot tell them apart cannot know who is worth a phone call.
*Awaiting a form* is the list a reminder works from.

**After the final deadline.** The form goes read-only and states the deadline it closed at. The
workspace keeps a standing note that availability reflects what was submitted before the cut-off and
that short-notice cover should be confirmed with the person directly.

**When a member is locked out or renamed**, or when a new starter needs to appear: regenerate
`functions/roster-members.json` and re-run Operations → Set up accounts. Existing weeks gain a new
starter overnight while their first deadline is still ahead; weeks past it keep the population they
had.

---

## Deploy ordering — including the release that switches it back on

A push touching this feature fires all three deploy workflows **in parallel**, with no ordering
guarantee: Hosting (the page), Functions (the endpoints) and Rules (the read permission). Until all
three land, the page renders and reports a load failure — which is the correct behaviour and is
self-healing within a minute or two. While the feature is paused no client holds Overtime data to be
confused by, so the release that switches it back on meets the same window and heals the same way.

---

## Known temporary exceptions

One, stated in full in `ARCHITECTURE.md` → §3 and deliberately not re-explained here:

- **`EXC-003`** — the feature is **paused** (Nov 2026; [Paused](#paused-owner-nov-2026), above). When it returns,
  participation is the **restricted beta** it was: the audience ladder is server-owned, so widening it is a one-word
  edit plus `npm run generate:roster-members`.

---

## Push notices — targeted, and why that is the design rather than a limitation

The feature runs on deadlines, and without notices nothing nudges anyone: a window opens silently
overnight and the initial deadline passes silently at noon. A member who did not happen to open the
app that week became a permanent **No response** — the record the reviewer's workspace treats as
its most load-bearing distinction, manufactured by the absence of a reminder rather than by the
person. Two notices close that, both built by the pure `askedNotice`/`reminderNotice` in
`overtime-core.js` and both sent by `sendTargetedPush` to member uids resolved from the account
email (the SAME derivation `setupRosterAuth` provisions with, so the two cannot disagree):

- **Asked** — when a member joins a window's population, at creation or by the nightly top-up. ONE
  notice per member per scheduler run however many weeks it put them into, naming their soonest
  initial deadline: the tag collapses the lock screen, but each send still buzzes, and five buzzes
  in five seconds about one page is not this app's register.
- **Reminder** — the morning the initial deadline falls, ONLY to participants who have submitted
  nothing (a withdrawn participant is no longer asked; somebody who answered has nothing to be
  reminded of). `reminderDue`'s 24-hour lookahead selects exactly one 05:00 run per window, and the
  server-written `reminderSentAt` stamp — claimed in a transaction BEFORE the send — makes that
  morning idempotent. Anybody the same run has just ASKED is left out: "answers due today"
  seconds after "form open" reads as a failure to act on something they were only just given.

**There is deliberately no broadcast branch.** During the restricted beta a fan-out would ping ~50
staff about a restricted beta; at full launch, targeted-to-participants IS everyone eligible, so
the reach widens with the audience automatically and no notification code changes at launch. A
member with no Firebase account or no subscribed device is silently skipped — fail closed, per
member — and no push can ever fail the write it announces.

---

## Full-launch checklist — everything that changes when the beta ends

Consolidated here because one missed item would ship a half-launched feature. Work through ALL of
them, after the steps in [Paused](#paused-owner-nov-2026) have switched the feature back on; each
names its home.

1. **Widen the audience** — the one-word edit in `functions/overtime.js`'s `currentAudience`
   (`EXC-003` above), plus `npm run generate:roster-members`.
2. **Drop `CONFIG.OVERTIME_BETA`** from `roster-data.js` and regenerate — participation then follows
   eligibility alone. The nav pill and page policy already gate on `canOpenOvertime`, which needs no
   change (auth-policy.js keeps the reviewer/participant split).
3. ~~**Remove the beta banner**~~ — **done early**, by owner decision rather than as a launch step
   ("everyone on the beta knows it is a beta"): `.ot-beta` is gone from `overtime.html`
   and `overtime.css`, and `e2e/overtime.spec.js` asserts its absence. Checked at the same time:
   `overtime-tips.js` no longer carries any beta wording, and the two reviewer-side "Beta audience"
   labels (`overtime-manager.js`, `overtime-review-controller.js`) read `w.audience === 'restricted'`
   from the data, so they retire THEMSELVES the moment item 1 widens the audience. Nothing here is
   left to do by hand at launch.
4. ~~**Arm the retention purge**~~ — **nothing to do.** It arms itself on 1 Dec 2026; see
   *Retention* above. Evidence row `VAL-OT-001` is settled by reading one of the ten dry runs that
   precede it, which is optional rather than a gate.
5. **Re-check the reviewer workspace at scale** — the By-day view renders every participant under
   every date; at ~50 staff that is ~350 rows under the ALL lens. Decide between defaulting the day
   lens to the week's first date and collapsible day sections. (The empty-section invariant stands
   either way: a hidden "No response" makes "nobody outstanding" look like a render failure.)
6. **Finish the revision-read economics if needed** — the overview already skips the read for
   single-revision heads (most members), so the remaining cost is one read per member who resubmitted.
   If that ever matters at 50 members, lazy-load revisions on row expand; never store a derivation.
7. **Notifications need nothing** — see above; targeted reach scales itself. Confirm the asked
   notice's first full-roster morning in the Functions log (`[overtimeAsked]`) the day after launch.
   Know the SHAPE of that morning before it happens: a notice costs one `getUserByEmail` per named
   member plus one `pushSubscriptions` query per resolved uid, all issued in parallel — at ~50 that
   is ~100 concurrent lookups in one scheduler run, against a targeted sender written for the one or
   two admins a reset request reaches. It is well inside Firestore and Auth limits and needs no
   change; it is recorded so a burst in the logs reads as expected rather than as a fault.

### Evidence to gather during the beta — deferred by decision, not by omission

An August 2026 external review proposed more than the items that shipped. The rest was deferred
because each needs evidence only real use produces — building them on a restricted beta means
guessing — and none can be gathered while the feature is paused. When the beta resumes, watch for
these signals and act on the item they belong to:

- **Does anyone hold the Manager view open through arriving submissions?** If yes, replace the
  Refresh button + visibility refetch with a Firestore listener on the submission heads. The
  current shape was chosen because a listener costs a read per arriving revision for every open
  workspace, which the beta cannot justify.
- **Do reviewers scroll past healthy Upcoming Weeks rows to reach the workspace?** If yes, collapse
  created-and-quiet weeks to a single line. (Review #6.)
- **Do members re-open a submitted form often?** If yes, compact the seven answered rows into a
  summary with an Edit affordance — an owner call, proposed by two reviews independently.
  (Review #5.)
- **Does the participants list dominate the workspace at full roster?** Checklist item 5 already
  carries the by-day scale decision; the review's collapse proposal (#7) is one of its options.
- **Do custom availability windows get used, and are split shifts ever wanted?** Ask the beta
  members directly before building multi-period days (#8) or an overlap warning (#9) — both change
  the submission schema, which is the expensive kind of change.
- **Is the printed call sheet used per-day or per-week?** Print currently emits the whole week;
  a day-lens-aware print (#11) is worth it only if someone actually prints. (The grade lens IS
  honoured on paper already.)
- **Screen-reader use of the lens strips** — the aria-live tightening (#14) and sticky filter
  strips (#13) wait for a real user report; both are cheap once a direction is known. (The member's
  form card stopped being a live region in Nov 2026, so one answer is no longer read out as the whole
  week; the reviewer's horizon and week cards still are.)

Two review items are records rather than signals: the server-file split (#16) stays governed by the
coordinator ratchet, and a member rename already has its recovery route (`uid` on the participant
doc — "Identity, naming and the rename route" above), so no migration utility is built until a
rename actually happens. One item was rejected outright: a push notice confirming a member's own
submission would announce what the receipt on their screen already states.

---

## Deliberately not built

- **No override write-back.** Availability is a declaration, not a roster change; nothing here
  writes to `overrides`.
- **No collection-group query, and so no composite index.** Participation is resolved by point reads
  across the retained windows — a couple of dozen at most — which keeps the first release free of the
  index deploy-ordering dance.
