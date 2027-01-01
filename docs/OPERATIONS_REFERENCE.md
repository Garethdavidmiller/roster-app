# Operations Reference — the regular jobs

*Last updated: December 2026 — v31.80 · Updated every 0.10 version*

What the person running the app does most weeks and whenever people change: the steps and facts, for the owner and for
an editor. Three companions hold what is needed less often:

| Need | File |
|---|---|
| **Somebody joins, leaves, changes grade or cannot sign in; the Error Log; leave and the clerks' sheet** | this file |
| **An upload has gone wrong**, or its code is changing: the Huddle and its Power Automate flow, the roster PDF, the Circular and Newsletter | [`UPLOADS_REFERENCE.md`](UPLOADS_REFERENCE.md) |
| **Now and then, or once**: replacing every document link, a refused deploy, what gates a release, turning the Pages mirror off, the retired PIN and design | [`OPERATIONS_RARE.md`](OPERATIONS_RARE.md) |
| **The new CEA link**: its page, its settings, and bringing it into the roster | [`NEW_LINK_START.md`](NEW_LINK_START.md) |

What to do this week, this month and on a date: `OWNER_GUIDE.md`. When something is broken: `RECOVERY_RUNBOOK.md`.

---

## Adding an Other Staff login

For somebody who needs the roster but has none of their own and no manager rights (owner, 23 Nov 2026). They sign in
under their own name and see everyone's roster read-only, the Travel links, the three documents and their own Settings.
No Admin, Pay Calculator, New CEA Link or Links Selector: the drawer hides those pills, and Admin and the Pay Calculator
each say why if reached another way.

1. **One row** in `teamMembers` (`roster-member-data.js`), in the shape at the foot of the array:
   `{ name: 'A. Surname', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true }`.
   `currentWeek` and `rosterType` are placeholders. Never put the name on a `CONFIG` role list: `validateTeamMembers`
   refuses it, because a role list carries that role's claim.
2. **`npm run generate:copies`** in the same commit, bump, push, merge. It writes their login, and their name into
   `otherStaffNames()` in `firestore.rules`: an Other Staff login alone may save an email on a domain other than
   Chiltern's (owner, 12 Dec 2026), and without it their own address is refused.
3. **Once Deploy Firebase Functions has finished,** Operations → Staff Login Accounts → **Set up accounts**. A plain
   member login, password their surname.
4. They sign in from the Calendar, choosing **Other Staff** in the grade list. Operations → Account status lists them.
5. Tell them with `.claude/skills/new-starter/welcome-email-other-staff.html` (the new-starter skill → Step 7).

Leaving: remove the row (`/leaver` — the managers' exception applies).

**What the server sees:** a plain member (`{ name, member }`). The grade narrows the PAGES on the client
(`auth-policy.js`, `otherStaff`) — UX, not the boundary (AUTH_AND_SESSIONS 6).

## Removing a staff member

**Use `/leaver`** (`.claude/skills/leaver/SKILL.md`), the only home of the steps and their reasons. The order matters:
**step 1, uploading their final roster PDF, comes before `hidden: true`** (which drops them from the parser's name
lists, so a later import reports them as `missingMembers`, reading exactly like an absence), and steps 5 and 6 read only
what step 3 has DEPLOYED.

**What the Set up accounts result lines mean:**

- **"Reset to the default password and signed out"** — an account at a roster email with no custom claim (registered
  from outside), or a DISABLED account it re-enables (a returning leaver's). Tell the member their password is their
  surname. The card names who a run will reset before you press it.
- **"Access reduced and signed out of every device"** — anyone a run took admin or manager from; their password is
  untouched.
- **Failures:** `reclaim-failed` or `re-enable-failed` (the latter stays disabled), `lookup-failed` or `stamp-failed` —
  nothing was done or no claims stamped for that name. Run Set up accounts again.
- **"A. Name (now another@address)"** in the leavers preview, or in "can still sign in" — an account that carries that
  person's permissions but is no longer at their roster address. Confirm disables it; the person signs in on the account
  Set up accounts makes at the roster address.
- A run with the leavers box ticked, the preview included, also switches off notifications that leavers disabled on an
  earlier run had saved again, and counts them. It says so when it could not.

## An admin joins or steps down

**Two lists in `roster-data.js`:** `ADMIN_NAMES` is every admin. `MASTER_ADMIN` is one of them, who alone may save
past the rest and days-in-a-row rules and October's 13-hour night, gets the Error Log notice, and is never counted.
- **Joining:** first check that Account status says **✓ Own** for them, or the admin's login opens with a surname. Then add the
  name, `npm run generate:copies`, bump and merge; once Deploy Firebase Functions is green, press **Set up accounts**. They sign
  out and in.
- **Stepping down:** take the name off, then the same steps. The result says "Access reduced" and their devices are signed out.
  The master admin going: name the next one in the same change.

## A member changes grade

**Their line has a date; their grade, for most purposes, does not.** A move to another line is a `rosterChanges` entry
with a `from` date (`.claude/rules/roster-data.md` → rosterChanges). Their grade is `role`, the grade NOW, and from the
release these treat them as the new grade on every date, past ones included: the roster import's name lists; where they
are listed (the member list, Team Week's tabs, the sign-in grade step); and the New CEA Link page.

**Record the old grade with its last day**, as `roleHistory: [{ role: 'CEA', until: new Date(2026, 10, 21) }]` — the day
BEFORE the change, midnight local, inclusive — and set `role` to the new grade. `roleOn(member, date)`
(`roster-roles.js`) reads the two together. **The leave allowance** follows it (owner, 16 Nov 2026, "role at the time":
the grade held on 31 December, or where that has no leave figure — Management — the latest graded post that year;
`allowanceRole`, `al-contract.js`; a `proRatedAL` figure wins). **The Pay Calculator** prices each payslip at the grade
held on its days (`.claude/rules/paycalc.md` invariant 17): nothing needs doing in it. **Never delete a `roleHistory`
entry**: without it the member reads as the new grade on every date worked, and every payslip is re-priced.

**One date the tests refuse:** a change of grade inside a pay award's backdated months (April to the payslip the award
is paid on). `paycalc-grade-wiring.test.mjs` fails; decide how that lump splits, with the payslip in hand, before dating
it.

**So release it between two uploads**: after the last week under the old grade is uploaded and before the first week
under the new one. Out of that order their row is skipped on one roster and reported missing on the other — and a
missing member reads exactly like an absence.

**Into management.** Give the row `role: 'Management'`, `hidden: true` and `managerOnly: true`, move it into the
Management block, add the name to `CONFIG.MANAGER_NAMES`, and run `npm run generate:copies` in the same commit. Keep the
row's `rosterType` and `currentWeek`: a test compares the successor's line against them. Then:

1. **From the release** their own shifts and leave are no longer shown (the records stay). Staff Login Accounts lists
   them with *wrong permissions* until step 2.
2. **Their manager access starts when Set up accounts is next pressed** — any press, for any reason — so leave the
   button alone until the day access should start. They then sign out and back in.

Their login keeps working throughout, and the leaver sweep never touches a manager.

**The worked example:** the three moves of 22 November 2026, in `roster-member-data.js`, checked day by day by the
"22 Nov 2026" tests in `roster-data.test.mjs`.

## Changing a member's roster name

There is no rename procedure. A member's Pay Calculator figures are stored on each device under their name, so after the
change they stay under the old one, and a backup made under the old name is refused. **Ask them to note their figures
before the change** (KNOWN_LIMITATIONS.md → "A backup made under a member's old name does not restore under the new
one").

---

## Firebase Auth — full detail

### Email and password convention

| Display name | Firebase email | Firebase password |
|---|---|---|
| A. Example | a.example@myb-roster.local | example |
| Q. Double-Example | q.doubleexample@myb-roster.local | doubleexample |
| A. Exam | a.exam@myb-roster.local | examex |

Invented names, always: never write a colleague's beside their default password. The `@myb-roster.local` domain is
synthetic: nothing receives mail there.

**Three copies of the email rule, kept equal:** `nameToEmail` / `normaliseSurname` in `auth-identity.js`, the CommonJS
twin in `functions/auth-identity.js`, and `memberEmailFor` in `firestore.rules` (`storage.rules` repeats it,
held equal by `rules-claim-gate.test.mjs`) — a mismatch with the rules copy locks that member out.
`surname-parity.test.mjs` pins the first two, the whole-roster test in `firestore.rules.test.mjs` the third. The rules
engine's `lower()` lowers A–Z only, so `memberEmailFor` maps İ (U+0130) and the Kelvin sign (U+212A) by hand.

**The default password:** the surname, lowercase, letters only, **padded to at least 6 characters by repeating it**
(`"exam"` → `"examex"`): `surnamePassword` in `auth-identity.js`. The client never CREATES a missing account: only
Operations → Set up accounts does.

**Chosen passwords:** a member can set their own in Settings → Password, after which the surname no longer works for
them. How sign-in tries the two, and the migration stamps: AUTH_AND_SESSIONS.md → "The gated dual-attempt" and
"Password migration status".

**Somebody who cannot get in — Operations → Account status → their name → Give a code.** You see a one-time code once; read it
to them in person or on the phone. On the sign-in card they choose their name, then **"I have a code from the admin"**, type it
and set their own password. It works once, for 24 hours; a new code replaces the last. Their current password works until then,
unless you tick **lost or stolen**, which shuts the account out at once. How it works: AUTH_AND_SESSIONS.md → "One-time codes".

**The older way, "Reset to their surname instead"** under the same question (`resetMemberPassword`), sets the password back to
the surname and signs the member out everywhere. There is no self-service reset by email. Of either way:

- **A DISABLED account is refused**: its request row says "Account disabled — run Set up accounts", which re-enables
  it on the surname default.
- **The member is told** on their own devices, never the password or the code — of a reset at once, of a code when it is
  used — unless the phone is lost (step 5 below). If no notice reaches them, the reset still stands and Operations says so: **tell them
  yourself**, because they have been signed out everywhere with no idea why.
- **Signed out means signed out:** every device must then type a password (AUTH_AND_SESSIONS.md 23).

### Locked-out member → reset request queue

Design and accepted risks: `AUTH_AND_SESSIONS.md` → "The reset-request queue".

1. **Member** taps "Can't get in?" under Sign in → `requestPasswordReset`, a public endpoint.
2. **Function** upserts `resetRequests/{memberName}` — `requestedAt`, `count`, `provisioned`, `disabled`. The name
   must be on the server-owned roster, and **no free text is ever stored**.
3. **Admin push** — a recorded request (never a throttled repeat) sends `🙋 Reset requests — N waiting` to the
   **admin's devices only**, opening `operations.html#reset-requests`. A burst within five minutes rings once. The
   push is a courtesy; the row is the doorbell.
4. **Admin** acts in Operations → Account status (Give a code or the older Reset, either of which clears the row; or **Set up accounts** where the row
   says *No account yet* or *Account disabled*). *Their code was stopped* means five wrong tries: ask if that was them. **A request proves nothing about who sent it** — confirm
   with the member first.
5. **The member is told, on their own devices** (above), opening `settings.html` at the Password card. In the
   response, read **`notified`** beside `revoked`: the password has already changed, so a push failure
   never means the reset failed.

   **A lost or stolen phone: tick the box.** "Their phone is lost or stolen" (unticked by default) sends no notice —
   it would land on that phone's lock screen — and deletes every push record the account owns; the result says so, or
   says the records could not be removed and to reset again with the box ticked. **Tell the member yourself**, and
   ask them to sign in on another device and choose a new password promptly: until then the password is the surname,
   which the sign-in card names, so whoever holds the phone could type it too.

### Sign-in statistics

Operations → Usage → **People using the app** is an **exact** count of people, from `getSignInStats` (admin-only),
which reads Firebase Auth's own records and returns integers only. It covers the current server-owned roster minus the
master admin. **Active in the last 7 / 30 days** is the later of an account's last sign-in and its last token refresh, so a
member who stays signed in still counts. `neverSignedIn` is the actionable figure. **Notifications on** counts
`pushSubscriptions` records (devices, not people; the master admin's left out) and how many are Apple devices.

---

## The Error Log card — one row a fault

The same page and message are **one row**, saying how often and by how many people, with the devices and where it ran
(the record's `context`). **Resolve on the row resolves every report of it**; a resolved fault that comes back is a
new row. Details folds each report's time, person, device and version, and the stack (line numbers are the published
file's: `strip-comments.mjs --line`). Copy details never carries a name. Grouping: `groupClientErrors`
(`client-errors.js`); card: `operations-errors.js`.

## The Error Log notification (the master admin's phone only)

When new entries reach the Error Log, the master admin's phone is told once — `🐛 Error Log — 3 new`, "1 error and 2 slow
saves. Tap to open the Error Log." — opening `operations.html#error-log`. Owner's request, 13 November 2026 ("only for
my login the master admin").

- **Who gets it:** the name in `roles.master` of `roster-members.json` (`CONFIG.MASTER_ADMIN`), on an enabled account with the `admin` claim,
  on each device where that login turned notifications on (on an iPhone, only in the installed app). Sent with
  `sendTargetedPush`, never `fanOutPush`.
- **What it never says:** a name, page, version or message. Counts only — it shows on a lock screen.
- **When:** `sendErrorLogNotification` (Cloud Scheduler) checks every 15 minutes and sends **at most one notice an
  hour**, counting everything unresolved since the last notice a device took; it says "N+ new" past the first hundred.
  **The first check after deployment sends nothing** — it sets the starting line.

**If a notice never comes:**
- Check notifications are on for the admin login on that phone (Settings → Notifications).
- Cloud Logging, function `sendErrorLogNotification`: each notice logs `[errorLog] N error(s), N slow save(s); N
  device(s) accepted`. `not an enabled admin account, so not told` means the account or claim is wrong — run
  Operations → Staff Login Accounts → Set up accounts. `the notice reached no device` means no subscription took it;
  the entries are counted again an hour later.

**To stop it:** turn notifications off on that phone. Pausing its job (GCP console → Cloud Scheduler → Pause) stops it
everywhere, but only until the next Functions deploy re-creates it. For good: remove `sendErrorLogNotification` from the
builder's return in `documents.js` and from `functions-surface.test.mjs`, and deploy.

**It is free:** three Cloud Scheduler jobs are; we have three. Rules:
`functions/error-log-notice.js`; sender: `functions/error-log-notify.js`; record: DATA_MODEL.md → `errorLogNotice`.

---

## Which year's allowance a January leave day comes out of

Some staff may take a few of one year's days in early January of the next (owner, 3 Nov 2026). By default a January day
counts against its own year; the **"Which year's allowance"** panel on Admin's Annual Leave card, beneath the Record
button for anybody with leave booked in January, lets it count against the year before. A member moves their own days, a
manager or the admin anyone's. Design and switch (`LEAVE_YEAR_CHOICE`): `leave-year.js`; field: `leaveYear`
(docs/DATA_MODEL.md).

- **Every January, from January 2026** (owner, 15 Nov 2026). The panel lists this year's January and next year's.
- **A day cannot move to a year with no days left, on the app's own figures.** That is only as good as the leave
  recorded for the year before: **check the panel's figure for it against the depot workbook before moving a day.** The rules
  cannot count across records, so a request sent around the app is not checked.
- **Against the depot workbook:** the app counts moved days in the earlier year, the workbook carries them forward as
  c/f. Next year's remaining agrees; last year's differs by exactly the moved days (AL_WORKBOOK.md §9).
- Switching the panel off hides it; moved days keep counting against the year they were moved to.

## Checking the clerks' leave sheet against the app

Operations → **Annual Leave sheet** (admin only) shows where the clerks' annual-leave workbook and the app disagree,
person by person, and why. For the people you confirm it:

- **adds the leave the app is missing**;
- counts leave the app already holds on a rest day you answer *Use a leave day*;
- writes leave over an absence or a timed shift you answer *Yes, leave — uses a leave day*;
- **removes leave the app holds that the sheet lacks**, where the sheet could have held it — the sheet is the highest
  authority (owner, 29 Nov 2026) — asking first where that leave was recorded over a swapped or changed day;
- sets an allowance that differs.

**That is all it ever writes**: any other difference is changed in Admin, with Change a Shift. Why it is built this way:
`docs/DECISIONS.md` → The annual leave uploader.

**Step 1, in a Claude session.** Upload the workbook and ask for a **leave file**. The session runs
`scripts/make-leave-file.mjs`, which reads the workbook by the `AL_WORKBOOK.md` method:

- It **asks** about anything it cannot settle mechanically — a name that does not match, a duplicate row, a January
  date, an unreadable comment date, dates beside a blank count with words (`NOT TAKEN`) — and writes nothing until
  answered. Names match only within their own grade block, and a one-word Sunday tag never by itself.
- It refuses a workbook not shaped as the method knows, and a row whose Used is blank while it still holds a name or a
  column-E figure or comment.
- Name answers travel inside the file, so the next copy does not ask again — unless the roster now says otherwise. Every
  other answer is asked again on every copy, because rows move.

**The file names colleagues against their leave**, so it is kept outside the repository and never committed (the four
locks: KNOWN_LIMITATIONS.md → "Named colleagues' leave figures remain in git history"). It is **sealed**: the card
refuses a hand-edited file, and a correction goes back through the session.

**Step 2, on Operations.** Open the card and choose the file, drag it there, or paste its text. The card shows:

- **A summary:** how many need a look, how many agree, and who was not compared and why — leavers, managers (except for
  a year in which they held a graded post), anybody with no allowance on record, and anybody the app does not hold.
- **One fold per person:** chips name each kind of difference, and each day says what the SHEET has, then what the APP
  SHOWS (what the Calendar draws). **A person is under "Agree" only when the two figures agree.**
- **Leave only the app has**, and **January leave**: in the fold of anybody the Save would add January days for, tick
  each day last year's allowance is paying for, up to what last year has left. A day named only in a comment on a closed
  slot comes ticked. A January day the app already holds is moved in Admin, under "Which year's allowance".

The workbook is a quota grid and the app a leave record, so both can be right (AL_WORKBOOK.md §9).

| Chip | What it means | What to check |
|---|---|---|
| not in the app | the sheet has leave on a day the pattern has them working, and the app has nothing | whether the leave was booked |
| rest day to ask about | the sheet has leave on a rest day, and the app has nothing | whether it was a swapped working day, which only whoever booked it knows |
| costs nothing in the app | the app holds the leave on a rest day, so it costs nothing | where the day carries "Was it a swapped working day?", answer it. Without it, the record already says the day was a rest day |
| from another year's allowance | the app charges it to a different year's allowance | "Which year's allowance", above |
| differs | the app shows a shift, an absence or a rest day there instead | which of the two is right |
| with work recorded | the app shows RDW, an Other day or a Spare turn there | with care: recorded work is pay evidence |
| before their start date | the sheet has leave before the member's start date in the app, where the app shows and counts nothing | whether the start date in the app is right |
| only in the app | the app holds leave on a date the sheet does not have; the row says which year's allowance it costs, and whether a Save removes it | with the clerks, before confirming a person whose day the Save would remove |
| after the sheet ends | the app takes leave from this year's allowance on a date after the sheet's last one — a January day moved back | nothing, usually: the sheet will carry the day forward instead (AL_WORKBOOK.md §9) |
| undated over quota | the sheet deducts days over quota with no date | the dates, with the clerks, if the app is to hold them |
| allowance differs | the sheet's allowance and the app's disagree; the row gives each side's parts | `proRatedAL` and the joiner rows (AL_WORKBOOK.md §5 and §9); from the 2027 sheet, also a day in lieu for the Boxing Day before (§10, question 13); a 2027 Dispatcher at 24: question 19 first |
| figures differ | the two figures differ and nothing on the sheet says why — it should never show | report it: the card has met a case it does not know |

Never counted as a difference, and listed in a fold of their own: a day that agrees; a Sunday the clerks have tagged; a
**carried** day (the sheet and the app reach the same figure by different routes); and leave on a Spare day past that
week's first four (the app charges at most 4; the summary names those days for the clerks). Not counted as "only in the
app": leave on a Sunday, before a start date, or on 25/26 December of any year, and next January's days taken from next
year's allowance.

**Age.** Past **14 days** since the clerks last saved the sheet, or with no save date or one still to come, it still
compares but **cannot be saved** and its rows ask nothing: get a fresh copy. **Offline, it stops**: this device's copy
could call leave missing that is not.

**Your answers survive** a re-check, a new copy and the paste box, wherever the new check still asks **the same
question**; only Clear forgets them, and it asks first. An app update waits while a check runs, its answer is on screen,
or answers are unsaved — **Clear the check** when done to let it in.

**Step 3, the Save.** Under each person who needs a look, nothing is pre-chosen and an unanswered day is not saved:

- **Sheet leave on a rest day:** "Was it a swapped working day?" — *Use a leave day* or *Rest day — nothing recorded*.
- **Sheet leave on a day the app shows as an absence or a timed shift** (owner, 29 Nov 2026): "Was it leave?" — *Yes,
  leave — uses a leave day* writes leave over it, as Admin's leave card would; *No, keep the absence* / *No, keep the
  shift* writes nothing. Never asked of RDW, an Other day or a Spare turn.
- **Not asked, and the row says so** — change it with Change a Shift: a shift or absence recorded or changed after the
  clerks saved this copy, or when either time is unknown (the sheet could not know of it); a day an earlier Save brought
  into line that has since been changed; and a shift the weekly roster put in a week not yet worked (the next upload
  would put it back).
- **Leave only the app has** carries a line saying what the Save does with it. **Kept:** when a record of the day was
  written after the clerks saved this copy, when it comes out of another year's allowance, and — every day of theirs —
  when the person's sheet has over-quota days with no dates (or no totals row). **Not removed yet:** when the weekly
  roster put it in a week not yet worked. **Asked first** ("Remove this leave?", owner, 29 Nov 2026) when it was
  recorded over a swapped or changed day: *Yes, remove it* returns the day to what the roster has for it (a
  roster PDF's entry if there is one, otherwise the base pattern); *No, keep it* removes nothing. Otherwise the Save removes it, with every leave record of that day.
- **Confirm the person.** The box says what it does ("Add 2 days of leave for …, and remove 1 day of leave the sheet
  doesn't have"), beside that person's figures **after** the Save and whatever would still differ. There is no "accept
  all". When every answer keeps its day there is no box, and the button says **Nothing to save**.
- **Press Save.** Each day is checked as it is written: a day changed since the check is **refused, by name**, nothing
  of that person is written, and your answers stay. **Offline, nothing is written.** If the receipt says the Save
  **never started**, reload, check again and save.
- **The receipt** is read back from the server and names every *No* answer. If it says the Save **stopped part way**,
  check and save again: only the rest is sent.

**What it will not do.** Write a day that differs any other way, a Sunday, or 25/26 December; put back a day **removed in
the app since** this sheet was last saved here (shown, with "add it in Admin"); or save at all when the file is over 14
days old or undated, when a **newer copy has already been saved**, when the record of earlier Saves cannot be read, or
when you are not signed in as yourself.

**The log and the Undo.** Each Save is recorded (`alUploads`, admin only — DATA_MODEL.md). If the record cannot be
written or read back, the receipt says so and the **next check of the same file** records it. The latest Save of the
year that changed leave or an allowance has an **Undo**:

- It takes back only days nobody has changed since, naming the rest, and **puts back each day it removed** that still
  holds nothing — as leave, over the swap it had been recorded over, where it had one.
- Leave written over an absence or a shift goes **back to that absence or shift**. One the weekly roster had put there
  was still under the leave, so it shows again as the roster's own, and the next check asks about that day again. Any
  other is written back by you.
- A counted swap is never taken back.
- It works once. One that **stops part way** is finished by pressing it again; one pressed after the Save was undone
  elsewhere writes nothing and says so.
- Saves made with v26.13 or v26.14 have **no Undo**: take their days back in Admin. Records are kept for this year's
  sheet and last year's; an earlier year's sheet is a check only.

**Unsaved answers ask before they go** — on Clear, a drawer link, the header logo, signing out and closing the tab. They
are never stored: they name colleagues against their leave.
