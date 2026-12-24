# Operations Reference — the regular jobs

*Last updated: December 2026 — v30.80 · Updated every 0.10 version*

What the person running the app does most weeks and whenever people change: the steps and facts, for the owner and for
an editor. What changed at which version is in git, not here. Three companions hold what is needed less often:

| Need | File |
|---|---|
| **Somebody joins, leaves, changes grade or cannot sign in; the Error Log; leave and the clerks' sheet** | this file |
| **An upload has gone wrong**, or its code is changing: the Huddle and its Power Automate flow, the roster PDF, the Circular and Newsletter | [`UPLOADS_REFERENCE.md`](UPLOADS_REFERENCE.md) |
| **Now and then, or once**: replacing every document link, a refused deploy, what gates a release, turning the Pages mirror off, the retired PIN and design | [`OPERATIONS_RARE.md`](OPERATIONS_RARE.md) |
| **The new CEA link**: its page, its settings, and bringing it into the roster | [`NEW_LINK_START.md`](NEW_LINK_START.md) |

What to do this week, this month and on a date: `OWNER_GUIDE.md`. When something is broken: `RECOVERY_RUNBOOK.md`.

---

## Adding an Other Staff login

For somebody who needs the roster but has none of their own and no manager rights (owner, 23 Nov 2026).
They sign in under their own name and see everyone's roster read-only, the Travel links, and the Huddle, Circular
and Newsletter, plus their own Settings (password, notifications). No Admin, Pay Calculator,
New CEA Link or Links Selector: the drawer hides those pills, and Admin and the Pay Calculator each show a card saying
why if reached another way (owner, 24 Nov 2026).

1. **One row** in `teamMembers` (`roster-member-data.js`), in the shape at the foot of the array:
   `{ name: 'A. Surname', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true }`.
   `currentWeek` and `rosterType` are placeholders — the row is never drawn. Never put the name on a
   `CONFIG` role list: `validateTeamMembers` refuses it, because a role list carries that role's claim.
2. **`npm run generate:copies`** in the same commit, bump, push,
   merge. It writes their login, and their name into `otherStaffNames()` in `firestore.rules`: an Other Staff
   login alone may save an email on a domain other than Chiltern's (owner, 12 Dec 2026), and without
   it their own address is refused.
3. **Once Deploy Firebase Functions has finished,** Operations → Staff Login Accounts → **Set up
   accounts**. A plain member login, password their surname.
4. They sign in from the Calendar, choosing **Other Staff** in the grade list (it appears once the first
   such row exists). Operations → Account status lists them, with an "Other Staff" filter.
5. Tell them with `.claude/skills/new-starter/welcome-email-other-staff.html` (the new-starter skill →
   Step 7).

Leaving: remove the row (`/leaver` — the managers' exception applies).

**What the server sees:** a plain member (`{ name, member }`, no new claim), so the rules need nothing
new but the one list above (their email may be on any domain) — they read the roster and write only what any member writes for themselves. The grade narrows the
PAGES on the client (`auth-policy.js`, `otherStaff`), the UX layer, not the boundary
(AUTH_AND_SESSIONS 6).

## Removing a staff member

**Use `/leaver`** (`.claude/skills/leaver/SKILL.md`): the ordered steps, numbered 1 to 6 (4 retired), with
the reason for each — it is their only home. The order matters: **step 1, uploading their final roster PDF,
comes before `hidden: true`** (it drops them from the parser's name lists, so a later import reports them as
`missingMembers`, which reads exactly like an absence), and steps 5 and 6 read only what step 3 has DEPLOYED.

**What the Set up accounts result lines mean:**

- **"Reset to the default password and signed out"** — an account at a roster email with no custom claim
  (registered from outside before the server provisioned it), or a DISABLED account it re-enables (such
  as a returning leaver's). It stamps `resetAt` first, resets to the surname default, signs out every
  session, removes a disabled account's push records and enables it, and stamps the claims last. Tell
  the member their password is their surname. The card names who a run will reset before you press it
  (the audit's *no permissions* and *account disabled* reasons).
- **"Access reduced and signed out of every device"** — anyone a run took admin, manager or link
  designer from (`demoted`); their sessions are revoked at once, their password untouched.
- **Failures:** `reclaim-failed` or `re-enable-failed` (the latter stays disabled), `lookup-failed` or
  `stamp-failed` — nothing was done or no claims stamped for that name. Run Set up accounts again.
- **"A. Name (now another@address)"** in the leavers preview, or in "can still sign in" — an account that
  carries that person's permissions but is no longer at their roster sign-in address. Confirm disables it;
  the person signs in on the account Set up accounts makes at the roster address.
- A run with the leavers box ticked, the preview included, also switches off notifications that leavers
  disabled on an earlier run had saved again, and counts them. It says so when it could not.

## A member changes grade

A promotion, or a move into management, changes two things the app treats differently — which decides
when the change can be released.

**Their line has a date; their grade, for most purposes, does not.** A move to another line is a
`rosterChanges` entry with a `from` date (`.claude/rules/roster-data.md` → rosterChanges), so the days
before keep the old line whenever the release lands. Their grade is `role`, the grade NOW, and from the
release these treat them as the new grade on every date, past ones included: the roster import's name
lists (`npm run generate:copies`); where they are listed (the Calendar's member list, Team Week's
grade tabs, the sign-in grade step); and the New CEA Link page.

**Record the old grade with its last day**, as `roleHistory: [{ role: 'CEA', until: new Date(2026, 10, 21) }]`
— the day BEFORE the change, midnight local, inclusive — and set `role` to the new grade. `roleOn(member,
date)` (`roster-roles.js`) reads the two together. **The leave allowance** follows it (owner, 16 Nov 2026,
"role at the time": the grade held on 31 December, or where that has no leave figure — Management — the
latest graded post that year; `allowanceRole`, `al-contract.js`; a `proRatedAL` figure wins). **The Pay
Calculator** prices each payslip at the grade held on its days (`.claude/rules/paycalc.md` invariant 17)
and tells the member once — **nothing needs doing in it**. **Never delete a `roleHistory` entry**: without
it the member reads as the new grade on every date worked, and every payslip is re-priced.

**One date the tests refuse:** a change of grade inside a pay award's backdated months (April to the
payslip the award is paid on). `paycalc-grade-wiring.test.mjs` fails whichever commit brings the two
together; decide how that lump splits, with the payslip in hand, before dating it.

**So release it between two uploads**: after the last week under the old grade is uploaded and before
the first week under the new one. Upload a week out of that order and their row is skipped on one roster
and reported missing on the other — and a missing member reads exactly like an absence (`/leaver`, step 1).

**Into management.** Give the row `role: 'Management'`, `hidden: true` and `managerOnly: true`, move it
into the Management block, add the name to `CONFIG.MANAGER_NAMES`, and run
`npm run generate:copies` in the same commit. Keep the row's `rosterType` and `currentWeek`: it is
never drawn, and its line is what a test compares the successor's against. Then:

1. **From the release** their own shifts and leave are no longer shown (the records stay, as a leaver's
   do). Staff Login Accounts lists them with *wrong permissions* until step 2.
2. **Their manager access starts when Set up accounts is next pressed** — any press, for any reason — so
   leave the button alone until the day access should start. They then sign out and back in.

Their login keeps working throughout: a manager stays in the server's active list
(`getMembersForGrade('Management')`), so the leaver sweep never touches them.

**The worked example: 22 November 2026.** Three members moved that day — one CEA became a CES on a line a
colleague left, that colleague became a manager, and a third member moved from the bilingual link to the
main line the first had left. The week of 15 November had been uploaded, the week of 22 November was due
on 19 November, and manager access was to start on 22 November. The rows are in `roster-member-data.js`,
and the "22 Nov 2026" tests in `roster-data.test.mjs` check each move day by day.

## Changing a member's roster name

There is no rename procedure. A member's Pay Calculator figures are stored on each device under their
name, so after the change they stay under the old one, and a backup made under the old name is refused
(the app tells them to contact the admin). **Ask them to note their figures before the change.** Carrying
them across would need a former-name record, which does not exist (KNOWN_LIMITATIONS.md → "A backup made
under a member's old name does not restore under the new one").

## Firebase Auth — full detail

### Email and password convention

| Display name | Firebase email | Firebase password |
|---|---|---|
| G. Miller | g.miller@myb-roster.local | miller |
| C. Francisco-Charles | c.franciscocharles@myb-roster.local | franciscocharles |
| L. Atrakimaviciene | l.atrakimaviciene@myb-roster.local | atrakimaviciene |

The `@myb-roster.local` domain is synthetic — not real addresses; Firebase Auth accepts the format.

**Three copies of the email rule, kept equal:** `nameToEmail` / `normaliseSurname` in `auth-identity.js`
(re-exported by `firebase-client.js`), the CommonJS twin in `functions/roster-parse-helpers.js` (Cloud
Functions cannot import browser modules), and `memberEmailFor` in `firestore.rules` — a mismatch with the
rules copy locks that member out. `surname-parity.test.mjs` pins the first two, and the rules suite's
whole-roster test in `firestore.rules.test.mjs` the third. The rules engine's `lower()` lowers A–Z only,
so `memberEmailFor` maps İ (U+0130) and the Kelvin sign (U+212A) by hand; the rules suite pins six such
names.

**The default password:** the surname, lowercase, letters only, **padded to at least 6 characters by
repeating it** (Firebase's minimum — `"tuck"` → `"tucktu"`). The single source is `surnamePassword` in
`auth-identity.js`. `ensureFirebaseSession()` uses it to re-establish an un-migrated member's session on
load. The client never CREATES a missing account: only Operations → Set up accounts provisions one.

**Chosen passwords (`AUTH_AND_SESSIONS.md` → "Chosen passwords").** A member can set their own in Settings → Password,
after which the surname no longer works for them. Sign-in tries the typed value, and when it spells the
member's surname it tries the surname default first (`credentialCandidatesFor` →
`ensureFirebaseSession`). Migration state (`passwordSetAt` vs `resetAt`) lives in `passwordStatus`.

**Admin break-glass — Operations → Account status → Reset** (`resetMemberPassword`). It sets the password
back to the surname default (`nameToPassword`, the functions-side twin of `surnamePassword`, held equal
by `surname-parity.test.mjs`) and revokes the member's sessions. There is no email-based self-service
reset yet.

- **A DISABLED account is refused** — a reset would leave it unable to sign in. The reset-request card
  marks it "Account disabled — run Set up accounts", which re-enables it on the surname default.
- **The member is told** on their own devices: `🔑 Password reset — set a new one`, never naming the
  password (a push renders on a lock screen) — unless *Their phone is lost or stolen* is ticked (below,
  step 5). If no notice reaches them, the reset still stands and Operations says so: **tell them
  yourself**, because they have been signed out everywhere with no idea why.
- **Signed out means signed out:** a silent sign-in on a session older than the reset is refused
  (`sessionPredatesReset`, `auth-identity.js`), so every device must type a password
  (AUTH_AND_SESSIONS.md 23).

### Locked-out member → reset request queue

The one flow that starts with **no identity at all**, so it runs through the only public unauthenticated
endpoint rather than a client write. Design and accepted risks: `AUTH_AND_SESSIONS.md` → "The reset-request queue".

1. **Member** taps "Can't get in?" on the login overlay (always there, under Sign in) →
   `requestPasswordReset` (`account-calls.js` — the one account call that sends **no** token) → the
   `requestPasswordReset` Cloud Function.
2. **Function** upserts `resetRequests/{memberName}` — `requestedAt`, `count`, `provisioned`, `disabled`
   (no account, or a disabled one, means the remedy is **Set up accounts**, not Reset). Keyed by member
   name on purpose, so the collection cannot outgrow the roster; the name must be on the server-owned
   roster (`processMembers`), and **no free text is ever stored**.
3. **Admin push** — a genuinely recorded request (never a throttled repeat) sends
   `🙋 Reset requests — N waiting` to the **admin's devices only** (`sendTargetedPush`, never
   `fanOutPush` — `.claude/rules/notifications.md`), opening `operations.html#reset-requests`. A burst
   within five minutes rings once. The push is a courtesy — the Firestore row is the doorbell.
4. **Admin** acts in Operations → Password Reset Requests (Reset, or Set up accounts where the row says
   *No account yet* or *Account disabled*), then clears the row (`clearResetRequest`). **A request proves
   nothing about who sent it** — confirm with the member first (AUTH_AND_SESSIONS.md → "The reset-request queue"). No client, the
   admin included, can create or update a request; only the function writes.
5. **The member is told, on their own devices.** `resetMemberPassword` sends
   `🔑 Password reset — set a new one` via `sendTargetedPush`, opening `settings.html` at the Password
   card. **The new password is never in the payload.** Read **`notified`** beside `revoked` and
   `stamped`: the password has already changed by then, so a push failure never means the reset failed,
   and any reset nobody was told about is your cue to reach the member another way.

   **A lost or stolen phone: tick the box.** "Their phone is lost or stolen" (unticked by default) sends
   no notice — it would land on that phone's lock screen — and deletes every push record the account
   owns; the result says so, or that the records could not be removed and to reset again with the box
   ticked. **Tell the member yourself.** The password is the surname default afterwards and the sign-in
   card names it, so ask them to sign in on another device and choose a new one promptly — until then,
   whoever holds the phone could type it too.

A device that subscribed before `owner` was stamped on subscriptions needs nothing doing: `notif.js`
re-saves the record with its owner at the next load.

### Sign-in statistics

Operations → Usage → **People using the app** shows an **exact** count of people, from `getSignInStats`
(admin-only), which reads Firebase Auth's own records — nothing new is stored. It is filtered to the current
server-owned roster minus the admins (so an un-swept leaver cannot inflate it) and returns integers only, no
identity. **Active in the last 7 / 30 days** is the later of an account's last sign-in and its last token
refresh (`lastRefreshTime`): a signed-in app refreshes its token about hourly while open, so a member who
stays signed in for weeks still counts, which a sign-in date alone missed. Each person counts once however
many devices they use. `neverSignedIn` is the actionable figure. **Notifications on** counts the
`pushSubscriptions` records (devices, not people; the admin's left out), and how many are Apple devices; a
failed read of that collection leaves the section off rather than failing the card.

## The Error Log card — one row a fault (v28.80)

The same page and message are **one row**, saying how often and by how many people ("Seen 3 times · 2 people"),
with the devices and, from v28.80, where it ran — the GitHub Pages copy, the installed app,
during start-up (the record's `context`). **Resolve on the row resolves every report of it**; a resolved fault
that comes back is a new row. Details folds each report's time, person, device and version, and the stack (line numbers
are the published file's: `strip-comments.mjs --line`). Copy
details carries the context and how widespread, never a name. The grouping is `groupClientErrors`
(`client-errors.js`); the card is `operations-errors.js`.

## The Error Log notification (the admin's phone only)

**What it does.** When new entries reach Operations → Error Log, the admin's phone is told once —
`🐛 Error Log — 3 new`, "1 error and 2 slow saves. Tap to open the Error Log." — opening Operations at
the Error Log card (`operations.html#error-log`), and re-reading the log if the page was already open.
Added at the owner's request on 13 November 2026 ("only for my login the master admin").

**Who gets it.** The admin only: the name in `roles.admin` of the server-owned `roster-members.json`, on
an enabled account with the `admin` claim, on each device where that login turned notifications on
(Settings → Notifications; on an iPhone, only in the installed app). Sent with `sendTargetedPush`, never
`fanOutPush`, so it cannot reach anyone else.

**What it never says.** Counts only — no name, page, version or message (a notification shows on a lock
screen).

**When.** `sendErrorLogNotification` (Cloud Scheduler, europe-west2) checks every 15 minutes and sends
**at most one notice an hour**, counting everything since the last notice a device took; entries
resolved by the check are not counted. A notice covers the first hundred new entries, and says "N+ new"
when more are waiting. **The first check after deployment sends nothing** — it sets the starting line, so
existing entries are never announced.

**If a notice never comes:**
- Check notifications are on for the admin login on that phone (the Settings card says).
- Cloud Logging, function `sendErrorLogNotification`: each notice logs `[errorLog] N error(s), N slow
  save(s); N device(s) accepted`. `not an enabled admin account, so not told` means the account or claim
  is wrong — run Operations → Staff Login Accounts → Set up accounts. `the notice reached no device`
  means no subscription took it; the entries are counted again an hour later.

**To stop it.** Turning notifications off on a phone stops it there. Pausing its job (GCP console → Cloud
Scheduler → the job named after the function → Pause) stops it everywhere, but only until the next
Functions deploy re-creates it. To end it for good, remove `sendErrorLogNotification` from the builder's
return in `documents.js` and from `functions-surface.test.mjs`, and deploy.

**What it costs.** Nothing: it is one of two Cloud Scheduler jobs, and three are free per billing account. Its 96 runs a day sit far inside the
free allowances. Rules: `functions/error-log-notice.js`; sender: `functions/error-log-notify.js`; its
record: DATA_MODEL.md → `errorLogNotice`.

## Which year's allowance a January leave day comes out of

Some staff may take a few of one year's days in early January of the next (owner, 3 Nov 2026). By
default a January day counts against its own year; the **"Which year's allowance"** panel on Admin's
Annual Leave card lets it count against the year before. A member moves their own days, a manager or the
admin anyone's, and a day can never move to a year with no days left. Design: `leave-year.js`; field:
`leaveYear` (docs/DATA_MODEL.md).

- **Every January, from January 2026** (owner, 15 Nov 2026). The panel lists this year's January and
  next year's, so a January stays on it until the end of its own year.
- **The cap reads the app's own figures for the earlier year.** For January 2026 it is only as good as
  the 2025 leave recorded in the app: where 2025 was not all recorded the panel shows days left that were
  taken. **Check the panel's 2025 figure against the depot workbook before moving a day.**
- **It is ON** — `LEAVE_YEAR_CHOICE` in `leave-year.js`, with the assertion in `leave-year.test.mjs`. It
  was switched on only after **Deploy Firestore and Storage Rules** had finished, because the rules that
  accept `leaveYear` and the app that writes it deploy in parallel (CLAUDE.md → Workflows). Switching it
  off hides the panel; moved days keep counting against the year they were moved to.
- **Check it:** Admin → Record Annual Leave for somebody with leave booked in January — the panel appears
  beneath the Record button.
- **What the app cannot enforce:** "no more than the previous year has left" is a count across records,
  which rules cannot take; a request sent around the app is not checked — the same footing as the
  booking's over-allowance warning.
- **Against the depot workbook:** the app counts moved days in the earlier year, the workbook carries them
  forward as c/f. Next year's remaining agrees; last year's differs by exactly the moved days
  (AL_WORKBOOK.md §9).

## Checking the clerks' leave sheet against the app

Operations → **Annual Leave sheet** (admin only) shows where the clerks' annual-leave workbook and the app
disagree, person by person, and why. For the people you confirm it **adds the leave the app is missing**,
counts leave the app already holds on a rest day you answer *Use a leave day*, writes leave
over an absence or a timed shift you answer *Yes, leave — uses a leave day*, and — the
sheet being the highest authority (owner, 29 Nov 2026) — **removes leave the app holds that the sheet
lacks**, where the sheet could have held it, asking first where that leave was recorded over a swapped
or changed day (Step 3). **That is all it ever writes**: any other difference
is changed in Admin, with Change a Shift. Its design decisions:
`docs/DECISIONS.md` → The annual leave uploader.

**Step 1, in a Claude session.** Upload the workbook and ask for a **leave file**. The session runs
`scripts/make-leave-file.mjs`, which reads the workbook by the `AL_WORKBOOK.md` method:

- It **asks** about anything it cannot settle mechanically — a name that does not match, a duplicate row,
  a January date, an unreadable comment date (`24 Dec`, `Christmas Eve`, a half day), dates beside a blank
  count with words (`NOT TAKEN`) — and writes nothing until answered. Names match only within their own
  grade block, and a one-word Sunday tag never by itself.
- It refuses a workbook not shaped as the method knows, and a row whose Used is blank while it still holds
  a name or a column-E figure or comment.
- Name answers travel inside the file, so the next copy does not ask again — unless the roster now says
  otherwise. Every other answer is asked again on every copy, because rows move.

**The file names colleagues against their leave**, so it is kept outside the repository and never
committed: the script will not write inside a checkout, `.gitignore` covers the names a phone gives a
download, the commit hook refuses one by any name (where installed), and `leave-file-privacy.test.mjs`
fails in CI if one is tracked — the alarm, not the lock. It is **sealed**: the card refuses a hand-edited
file. A correction goes back through the session.

**Step 2, on Operations.** Open the card and choose the file, or paste its text. The card reads every
comparable member's records and shows:

- **A summary:** how many need a look, how many agree, and who was not compared and why.
- **One fold per person:** chips name each kind of difference, and each day says what the SHEET has, then
  what the APP SHOWS (what the Calendar draws, not a stored record no screen shows). **A person is under
  "Agree" only when the two figures agree.**
- **Leave only the app has.**
- **January leave**, in the fold of anybody the Save would add January days for (22 Dec 2026): tick each day last
  year's allowance is paying for, up to what last year has left. A day named only in a comment on a closed slot
  comes ticked. A January day the app already holds is moved in Admin, under "Which year's allowance".

The card names each difference as a fact about the two records, never one side being wrong — the workbook
is a quota grid and the app a leave record, and both can be right (AL_WORKBOOK.md §9).

| Chip | What it means | What to check |
|---|---|---|
| not in the app | the sheet has leave on a day the pattern has them working, and the app has nothing | whether the leave was booked |
| rest day to ask about | the sheet has leave on a rest day, and the app has nothing | whether it was a swapped working day, which only whoever booked it knows. Admin's range card skips such a day, and its week grid warns that leave there uses a leave day (`.claude/rules/admin.md`, 30 Nov 2026) |
| costs nothing in the app | the app holds the leave on a rest day, so it costs nothing | where the day carries "Was it a swapped working day?", the same question from the other side. Without it, the record already says the day was a rest day (leave over RDW, a correction, an Other day or a Spare turn), and Admin never asks |
| from another year's allowance | the app charges it to a different year's allowance | see "Which year's allowance", above |
| differs | the app shows a shift, an absence or a rest day there instead | which of the two is right; a drawn absence asks "Was it leave?" (Step 3) |
| with work recorded | the app shows RDW, an Other day or a Spare turn there | with care: recorded work is pay evidence |
| before their start date | the sheet has leave before the member's start date in the app, where the app shows and counts nothing | whether the start date in the app is right |
| only in the app | the app holds leave on a date the sheet does not have; the row says which year's allowance it costs, and whether a Save removes it (Step 3) | with the clerks, before confirming a person whose day the Save would remove |
| after the sheet ends | the app takes leave from this year's allowance on a date after the sheet's last one — a January day moved back | nothing, usually: the sheet will carry the day forward instead (AL_WORKBOOK.md §9) |
| undated over quota | the sheet deducts days over quota with no date, so they cannot be matched to a day | the dates, with the clerks, if the app is to hold them |
| allowance differs | the sheet's allowance and the app's disagree; the row gives each side's parts (the sheet's carried-forward and joiner figures, the app's own note) | `proRatedAL` and the joiner rows (AL_WORKBOOK.md §5 and §9); from the 2027 sheet, also a day in lieu for the Boxing Day before, which the app adds and its note names (AL_WORKBOOK.md §10, question 13); a 2027 Dispatcher at 24: question 19 first |
| figures differ | the two figures differ and nothing on the sheet says why — a safety net that should never show | report it: it means the card has met a case it does not know |

Never counted as a difference, and listed in a fold of their own: a day that agrees, a Sunday the clerks
have tagged, a **carried** day (the carry-over working as designed — the sheet adds carried days and
counts January in this year, the app takes them from last year's allowance, and both reach the same
figure), and leave on a Spare day past that week's first four (a Spare week costs at most 4 days in the
app; the summary names those days for the clerks). A corrected sheet figure is explained on the row.

**Age.** The card says when the clerks last saved the sheet. Past **14 days** — or with no save date —
the comparison still shows but the file **cannot be saved**: ask for a fresh copy (DECISIONS.md →
The annual leave uploader, decision 4).

**Offline, it stops** — a read from this device's copy could call leave missing that is not.

**The answer on screen is always for the file on screen.** Choosing another file, or typing in the paste
box, clears it; choosing the same file again re-reads it. **Your answers survive**: Check again, a new
copy and the paste box bring back every answer the new check still asks **the same question** of — an
answer to an absence is not kept once the day holds a shift, nor one to a shift once it holds another
time (30 Nov 2026). Only Clear forgets them,
and it asks first. An app update waits while a check runs, its answer is on screen, or answers are
unsaved — **Clear the check** when done to let it in. A notification tap waits only for an unsaved
confirmation or a *Yes* answer, or a running Save or Undo.

**Who is left out, and why:** leavers, managers (except for a year in which they held a graded post),
anybody with no allowance on record, and anybody the app does not hold — each named in the summary with
the reason **as the roster stands today**. A member in the app and not on the sheet is listed too. Not
counted as "only in the app": leave on a Sunday, before a start date, or on 25/26 December **of any year**
(no leave file can hold either day, so a 2025 sheet never offers one for removal), and next January's days
taken from next year's allowance.

**Step 3, the Save.** Under each person who needs a look:

- **A rest day is asked about**: "Was it a swapped working day?" — *Use a leave day* or *Rest day — nothing
  recorded*. Nothing is pre-chosen; an unanswered rest day is not saved.
- **Sheet leave on a day the app draws as an absence** (owner, 29 Nov 2026) is asked the same way: "Was it
  leave?" — *Yes, leave — uses a leave day* writes leave over the absence, as Admin's leave card would;
  *No, keep the absence* writes nothing.
- **Sheet leave on a day the app shows as a timed shift** (owner, 29 Nov 2026) is asked the same way:
  *Yes, leave — uses a leave day* writes leave over the shift, as Admin's leave card would (it costs a day);
  *No, keep the shift* writes nothing. A shift the weekly roster put in a week not yet worked is not asked
  (the next roster upload would put it back): change it in Admin. RDW, an Other day or a Spare turn never is.
  Only a time the security rules would write back is asked about (00:00–23:59).
- **Neither is asked when the shift or absence is newer than the sheet** (30 Nov 2026): recorded or changed
  after the clerks saved this copy, or when either time is unknown, the sheet could not know of it — the
  row says so ("Not asked: …"), and it is changed with Change a Shift. Nor on a day an earlier Save brought
  into line that has since been changed to a shift or an absence ("Changed in the app since …"). An Undo
  that puts an absence or a shift back writes it afresh, so that day is not asked about on the next check.
- **Leave only the app has** carries a line saying whether the Save removes it. It is **kept** when a
  record of the day was written after the clerks saved this copy (the sheet may not have it yet), when
  it comes out of another year's allowance, and — every day of theirs — when the person's sheet has
  over-quota days with no dates (or no totals row). It is **not removed yet** when the weekly roster put it
  in a week not yet worked (the next roster upload would put it back), and the line says what happens once
  the week has been worked: a Save removes it, or — where it was recorded over a swapped or changed day, as
  the roster upload records leave on a rest day — a Save asks first. Otherwise the Save removes it, with
  every leave record of that day.
- **Leave only the app has, booked over a swapped or changed day** (owner, 29 Nov 2026) is asked: "Remove
  this leave?" — *Yes, remove it* removes it like any other, and the day goes back to the base roster;
  *No, keep it* removes nothing and is named on the receipt. Unanswered, nothing is removed. Its Undo puts
  it back **with the swap**, so the day still costs a leave day.
- **Every answer No, nothing to confirm.** When a person's answers all keep their days, there is no box;
  the panel names those days instead ("As answered, nothing will be written for …"), and the Save button
  says **Nothing to save** while nobody has anything left to confirm or answer.
- **On a copy that cannot be saved** no row asks anything: a rest day says a Save would ask whether it was a
  swapped working day, and a shift or an absence says a Save would ask whether it was leave.
- **Confirm the person.** The box says what it does ("Add 2 days of leave for …", "…, count 1 booked rest
  day as swapped, and remove 1 day of leave the sheet doesn't have for …", "…, 1 of them recorded over a
  swapped or changed day"), beside that person's figures
  **after** the Save and whatever would still differ. There is no "accept all".
- **Press Save.** Each day is written as Admin's leave card writes it and checked as it is written: a day
  changed since the check — including one you booked by hand in Admin — is **refused, by name**, nothing
  of that person is written, and your answers stay. **Offline, nothing is written** and the review stays.
  If the page could not load what it saves with, the receipt says the Save **never started**: reload,
  check again and save.
- **The receipt** is read back from the server, so a Save whose answer was lost is still reported and
  recorded. It names every *No* answer (nothing written; existing leave left as it is). The
  card then re-checks the file. If it says the Save **stopped part way**, check and save again: only the
  rest is sent.

**What it will not do.** Write a day that differs any other way, a Sunday, or 25/26 December; put back a
day **removed in the app since** this sheet was last saved here (shown, with "add it in Admin"); or save
at all when the file is over 14 days old or undated, when a **newer copy has already been saved**, when the
record of earlier Saves cannot be read, or when you are not signed in as yourself.

**The log and the Undo.** Each Save is recorded (`alUploads`, admin only — DATA_MODEL.md): which copy, who,
when it began, which days it added and removed and which allowances it set — a Save that only removed leave
or only set allowances is recorded too; a Save that landed nothing records nothing. If the record cannot be written or
read back, the receipt says so and the **next check of the same file** records it. The latest Save of the
year that added or removed leave, or set an allowance, has an **Undo**, which takes back only its days nobody has changed since
(each record carries the Save's mark, removed by any later save of that day), keeping and naming the
rest, and **puts back each day it removed** that still holds nothing — as leave, written by you, over
the swap or change it had been recorded over, where it had one (the log's `removedReplaced`).
Leave it wrote over an absence goes **back to the absence**, written by you; leave it wrote over a shift
goes **back to that shift** (the log's `fromShift`), written by you — so a shift the weekly roster had put
there comes back as a **manual** one, which the next roster upload of that week will not replace. A counted swap is never taken back. It works once; an Undo that **stops part way** is finished by pressing
it again, and one that could not read the records took nothing back and stays on screen. It reads its record
again before it sends anything, so an Undo pressed on a page left open after the Save was undone elsewhere —
another tab, another admin — writes nothing and says the Save **had already been undone**. A removal is logged
only for a day the Save actually sent, so leave a manager cancelled in Admin during a Save that stopped early
is never put back by its Undo. Saves made with
v26.13 or v26.14 carry no marks, so they show **no Undo** — take their days back in Admin. Records are
kept for this year's sheet and last year's; an earlier year's sheet is a check only.

**Unsaved answers ask before they go.** Clear, a drawer link, the header logo, signing out and closing
the tab each ask while a confirmation or a *Yes* answer is unsaved; signing out also asks
while any change is still on its way to the server. The answers are never stored: they name colleagues
against their leave.
