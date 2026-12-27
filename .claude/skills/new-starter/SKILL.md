---
name: new-starter
description: Full checklist for onboarding a new staff member. Invoke this skill when the user asks to add a new starter, new team member, or new employee.
---

# New starter checklist

Run through the steps in the order they are numbered (step 6 waits for their own first sign-in), and
skip only a step whose heading limits it to some starters or calls it optional. The order matters most at step 3: the login can be made only
once step 2's functions deploy has finished.

## Step 1 — `roster-member-data.js` (always required; re-exported by `roster-data.js`)

- [ ] Add entry to `teamMembers` with `name`, `currentWeek`, `rosterType`, `role` — plus any optional fields that apply (`hidden`, `managerOnly`, `otherStaff`, `bilingualContract`, `noProRate`, `rosterChanges`; see `.claude/rules/roster-data.md`). A CEA who joins once the new link has started goes straight onto it: `rosterType: 'cea2027'`, not `'main'`
  - **Somebody with no roster and no manager rights** (an "Other Staff" login, owner 23 Nov 2026): follow OPERATIONS_REFERENCE.md → "Adding an Other Staff login" instead of this list — its one home.
- [ ] **Run `npm test`: a new name must not share a login with anybody already in `teamMembers`, leavers (`hidden`) included.** The login is made from the name (`nameToEmail`, `auth-identity.js`): the first part's letters, a full stop, then the rest of the name with everything but the letters a–z dropped, all in lower case — so "A. Mc Donald" and "A. McDonald" are ONE login. `auth-identity.test.mjs` refuses a clash ("X and Y would share the login …"), and the pay calculator's namespace test usually fails beside it on the same clash. Missed, Set up accounts would refuse to hand the other member's account over, and the new starter would be left with no login, listed as failed ("… holds an account claimed for …").
  - Change the NEW starter's roster name (more of the first name), never the existing member's: their Firestore records are filed under it.
- [ ] If joining mid-year: add `startDate: new Date(year, month-1, day)` — **midnight only, no time component**
- [ ] If joining mid-year: add `proRatedAL: { year: N }` — **ASK THE ROSTER CLERK AND TRANSCRIBE. Do not calculate it.**
  - The clerk's annual leave workbook (`Customer Service Annual Leave <year>.xlsx` → the **`New Marylebone Totals`** sheet, `AL allowance` column — not `Marylebone Totals`, the 2021 decoy: `docs/AL_WORKBOOK.md` §2) is the AUTHORITY for this figure (owner, 6 Sep 2026). It is a contractual number the roster office agrees and payroll works to; this app transcribes it.
  - **Read column E's comment as well as `AL allowance`** [measured, 8 Nov 2026]. For recent joiners the clerks
    keep `AL allowance` at the FULL grade figure and put the reduction in column E (`AL over depot quota`),
    with the start date, and sometimes the joining allowance itself, in E's threaded comment. The figure to
    transcribe is then `AL allowance − (E − any dated over-quota days)` — e.g. 32 − (25 − 2) = 9 — and
    `AL allowance` alone overstates it. Older joiners' rows type the pro-rated figure straight into
    `AL allowance`; both conventions are live in the same sheet (`docs/AL_WORKBOOK.md` §5).
  - **This step used to carry a formula, `⌈(daysRemainingInYear / 365) × entitlement⌉`, and it produced the wrong answer for every mid-year starter in the roster** (measured 6 Sep 2026 against the clerk's book). Two of the misses are a rounding difference a formula could in principle be fixed for; the others are not reachable by ANY formula from the fields in the roster data — prior AGENCY service, for one, means `startDate` is when somebody joined the payroll and not when their entitlement began accruing. A figure that depends on facts this app does not hold cannot be derived here, and a plausible derivation is worse than no derivation because nothing fails when it is wrong.
  - A rough day-count is fine as a SANITY CHECK — if the clerk's figure is wildly off what you expect, ask — but the clerk's number is what goes in the file.
  - **Do not add lieu days into `proRatedAL`.** A Dispatcher's bank-holiday lieu days are the clerks' count, transcribed into their own field, `lieuDays: { <year>: n }`, which `getALEntitlement` adds on top of the pro-rated base (owner, 29 Nov 2026), and the Boxing Day lieu day (for working a Boxing Day one was due to work) is added by `entitlementFor` (`al-entitlement.js`). Baking either into `proRatedAL` would count it twice. (Check the clerk has not already included them either.)
  - **Record nothing about the person beside the entry.** `roster-member-data.js` is world-readable, comments included: a row's comment states only the technical rule it needs (a reference-anchored `currentWeek`, a shared fixed pattern), never a date, a leave figure, where it came from or why it differs from a day-count — `public-data-classification.test.mjs` fails on one. The one-line comment the file allows is that `proRatedAL` is transcribed, not derived from `startDate`; pin an unusual figure in `roster-data.test.mjs` so nobody "corrects" it back to a formula.

## Step 2 — Regenerate `functions/roster-members.json`, ship it, and wait for the functions deploy (ALWAYS — including Management)

- [ ] Run `npm run generate:copies` — regenerates `functions/roster-members.json` from `roster-data.js`. **In the same commit as the `roster-member-data.js` change**; the sync is verified by `generated-copies.test.mjs`.
- [ ] Bump the version, push, and once it is on `main` **wait for Deploy Firebase Functions to finish green** — step 3 reads what it deploys.

That file carries several things, two of which a new starter depends on, which is why this step is unconditional — Management included, because skipping it for them is the direction that costs an outage:

| What | Who it affects | What breaks if you skip it |
|---|---|---|
| the AI parsing name lists | CEA / CES / Dispatcher | the member's shifts are silently excluded from every roster PDF import |
| the **server-owned auth lists** — `activeMembers` and `roles.admin`/`manager` | **everyone, Management included** | `setupRosterAuth` trusts THIS file, not the client's `CONFIG`, so the account is provisioned without its claim. A new manager can sign in, sees the pages, and every write on another member's behalf permission-denies |

## Step 3 — Firebase Auth (always required — and only once step 2's functions deploy has finished)

- [ ] **Wait for step 2's functions deploy to finish first.** `setupRosterAuth` creates accounts only
      for names in the DEPLOYED `functions/roster-members.json` — it reads no names from the request —
      so run before that deploy it creates nothing for the new starter and still reports success.
- [ ] ☰ → Operations → Staff Login Accounts → **Set up accounts** (creates the login)
- [ ] Confirm password convention in `OPERATIONS_REFERENCE.md`
- [ ] Or **give them a one-time code** instead of the surname password: Account status → their name → Give a code. It lasts 24 hours, so give it when they are ready to sign in. (The welcome emails still name the surname password; retiring that is decided and not yet done: `SECURITY_RELEASE_PLAN.md` → C5.)
- [ ] **Record their work email** — Operations → Account status → Set email. Nothing prompts for this: a new starter's email is only ever added here (or by them in Settings → Work Email). Miss it and the account simply has no email on file, silently — the Account status card's "No work email" line is where you'd notice.

## Step 4 — Managers only: provision the claim

- [ ] Wait for the deploy first, as step 3 says — `setupRosterAuth` reads the DEPLOYED `roster-members.json`, so running Set up accounts before the functions deploy stamps the old list
- [ ] Then Operations → **Set up accounts**, which creates the account AND sets the `manager` claim
- [ ] The claim lands in the token, so an ALREADY-signed-in manager keeps a stale one until it refreshes. Writes self-heal through `writeWithClaimRetry` (permission-denied → force refresh → retry once), so this resolves itself — but a brand-new account has nothing to self-heal from until Set up accounts has run

## Step 5 — verify it actually took

- [ ] Operations → Staff Login Accounts → read the block above the button

It should say **“Everyone on the roster has a login, and no leaver still has one.”** If step 3 or 4
was missed, it names the person and says which: *no account*, *account disabled*, or *wrong
permissions* — and the **Needs attention** strip at the top of the page carries the item until it is
fixed. Every one of those three is otherwise **silent**: the new starter appears correctly on every
screen in the app and finds out when they try to sign in, and a manager without their claim signs in
fine and then permission-denies on every write for somebody else.

It checks only the names the DEPLOYED roster holds, so it cannot see a starter whose step 2 has not
reached the server — read it once that deploy has finished, never before. If the block says it
*couldn’t check*, that is neither answer. Retry it; do not read it as done.

## Step 6 — Pay calculator verification (mid-year CEA and CES joiners only — the calculator does not open for a Dispatcher or a manager: `gradeForRole` returns null)

- [ ] **On their own device, once they have signed in (so after step 7). Never sign in as them**: whoever does is made to choose a new password (`password-force.js`), and the surname in the welcome email stops working
- [ ] Open the Pay Calculator with them, and check the joining period shows the 📅 “You joined on …” line with the right pro-rated contracted hours
- [ ] Joining period = the FIRST pay period whose cut-off is on or after the start date
- [ ] Expected pro-rated hours = `Math.round(140 × daysEmployed / totalDays)`, the two counts as `proRateDays` (`paycalc-calc.js`) computes them. **The second count is ONE MORE than the calendar days with both ends in** (20 April to 2 May is 13 days, and counts 14): it follows a real joiner's payslip

## Step 7 — tell them it exists (optional, but nothing else does)

- [ ] Send the welcome email, from this folder. Which file depends on who they are:

| Who | Send | Its Pay Calculator section says |
|---|---|---|
| a CEA already working at Marylebone | `welcome-email-cea.html` | it works for them |
| a CES (a supervisor) already working at Marylebone | `welcome-email-ces.html` | it works for them |
| a Dispatcher already working at Marylebone | `welcome-email-dispatcher.html` | it does not work for them yet |
| an Other Staff login (no roster of their own) | `welcome-email-other-staff.html` | nothing: there is no section 4, the calculator is not in their menu |
| a new manager (Step 4) | `welcome-email.html`: grade Management, the OTHER STAFF opening and section 3, no section 4 | nothing: they have no roster and the calculator does not open for them |
| any other new starter | `welcome-email.html`, making its three choices | the one for their grade |

The four ready-made copies are `welcome-email.html` with its choices already made: the
existing-staff opening (Other Staff's own, for theirs), their grade, What it does, and the Pay
Calculator section for that grade. Only the first
name, roster name and surname password are left to fill. They exist so that everybody in a
grade is sent the same email: the CEA's is the one sent to a CEA on 7 Nov 2026 (owner, 8 Nov 2026:
"so a consistent version can be used for CEAs"), and the supervisor's and the Dispatcher's follow it
(owner, 11 Nov 2026), and the Other Staff copy since the staff PIN those colleagues used was retired
(owner, 24 Nov 2026). **A change to the wording belongs in `welcome-email.html` alone**:
`npm run generate:copies` writes each copy from it, below the copy's own header, and
`generated-copies.test.mjs` fails until it has run. On the day the calculator gains Dispatcher
rates, the generator writes the other Pay Calculator section into the Dispatcher's copy, which until
then tells them to ignore it.

Nothing in the app introduces itself. A new starter is provisioned, appears on every screen, and
has no idea any of it is there; the only thing that closes that gap is somebody telling them.

Copy the file into the email body as HTML and work through the checklist in its opening comment.
The general template carries the placeholders (preferred name, roster name, grade, surname password)
and three choices — the opening, What it does, and the Pay Calculator section for the
grade. **The last is the one that goes out wrong**: the calculator is
built on the CEA and CES hourly rates, so the positive version promises a Dispatcher something that
cannot work.

Two things to get right before sending:

- **Send it AFTER step 5 reads clean**, not before. An email that arrives ahead of the account tells
  somebody to try a password that does not exist yet.
- **Ask what they are called**, and put the roster name in as well. The sign-in list shows the
  published-roster form (an initial and a surname), so somebody looking for their first name does not
  find themselves.

**That's everything** — calendar display, team view, override eligibility, roster-assist pre-fill, and all subsequent pay periods are automatic.

---

## Mid-year joiner — field reference

| Field | Example | Purpose |
|-------|---------|---------|
| `startDate` | `new Date(2026, 3, 20)` | Midnight local time — no hours argument. `getBaseShift` returns `'RD'` before this. Scales contracted hours, London Allowance and the pension default for the joining period — never HPP, which accrues on the extras actually done (`.claude/rules/paycalc.md` invariant 7). |
| `proRatedAL` | `{ 2026: 23 }` | Override AL entitlement for joining year only (for a Dispatcher, the base only — `lieuDays` go on top). Standard entitlement resumes next year. |

## Formula invariant — do not break

`calcProRateFactor` in `paycalc-calc.js` — its header holds the invariant and a worked example
verified against a real joiner's payslip. In short: the period cut-off is at local noon and
`startDate` at local midnight, so the day count is always X.5 and `Math.round` resolves it up; the
difference is taken between wall-clock readings so a clock change cannot cost a day (`proRateDays`).
**`startDate` must be midnight local — a time component breaks the formula.**

## Removing a staff member

**Use `/leaver`.** The full ordered procedure lives there — it is a short ordered list (step 4 retired), two of which do damage
in the wrong order, and it stopped fitting in a footnote here.

The one line worth carrying in both places, because it is the step people get wrong and it belongs
to *this* skill's subject too: **upload their final roster PDF BEFORE setting `hidden: true`.**
`hidden` also drops them from the parser's name lists, so a later import reports their row as
`missingMembers` — the same advisory a genuine absence produces.
