# Owner's guide — running Marylebone Roster

*Written for the owner, in plain English. Not version-stamped; not a runtime asset. Every other document
in `docs/` is detail behind one of the sections here.*

This is the short version of what running the app involves: what to check, what to do when somebody says
something is wrong, and what has to happen on a date. Each section ends with where the full answer lives.

---

## After every release

A release is live once **Deploy Firebase Hosting** has finished in GitHub Actions — not at the merge. Then
run **`npm run test:live`**, or the same checks by hand in a private window. **"My phone works" proves
nothing**: an installed app opens from its own saved copy even when the live site is broken.

*The checklist:* `CLAUDE.md` → "Deployment health check"; `README.md` → "The test lanes".

---

## When a colleague says something is wrong

| They say | Look first at | Then |
|---|---|---|
| "I can't sign in" | Operations → **Password Reset Requests** and **Account status** | Make sure it's them. Account status → their name → **Give a code**: read it to them, and they choose a new password with it. A lost or stolen phone: tick **Their phone is lost or stolen**. `OPERATIONS_REFERENCE.md` → "Firebase Auth — full detail" |
| "My shift / leave is wrong" | Their Calendar, then Admin → **Change a Shift** for that week | If a roster upload put it wrong: `RECOVERY_RUNBOOK.md` → playbook B. If a record was deleted: playbook A |
| "The Huddle isn't there" | Operations → the Daily Huddle card | The Power Automate flow: `UPLOADS_REFERENCE.md` → "Huddle ingest — full detail", and its "Critical Power Automate gotchas" |
| "I get no notifications" | Their **Settings → Notifications** card | On an iPhone the app must be installed on the Home Screen. Still on the old GitHub Pages address? It closed on 17 Dec 2026 — send them to myb-roster.web.app |
| "My pay figure is wrong" | The Hours card on that payslip: is the badge **"⚠ Usual pattern only"**? Are rest-day hours in the **Rest Day Working** box? Is it the right payslip? | Re-fill from the calendar on a good connection. Then compare against their real payslip's lines |
| "The app is blank / won't load", or your phone says "App website — not loading" | The live check above | `RECOVERY_RUNBOOK.md` → playbook G (Hosting), or I (an outage) |
| Something odd that nobody can explain | Operations → **Error Log** | Each entry names the page and what failed |

*Full detail:* `RECOVERY_RUNBOOK.md` → "Incident playbooks" (A to J).

---

## Every week

- **Upload the roster PDF** — Operations → Weekly Roster. Read the review before saving: rows that start
  unticked are the app asking you to look. `UPLOADS_REFERENCE.md` → "Weekly Roster Upload — full detail".
- **The Daily Huddle arrives by itself** through Power Automate. Nothing to do unless it stops.
- **The Weekly Retail Circular and Marylebone Newsletter** are uploaded on Operations when they come out.

---

## Every month

- **On the 1st:** remove any app notice posted more than 180 days ago. Ask Claude to run `npm run expiries`,
  then `/new-notice` to retire what it lists. A test blocks every release once one is overdue.
- **Glance at the Error Log** and the **App Speed** card on Operations.
- **Ask Claude for the guide checks due this month** (`docs/GUIDE_SOURCES.md`, the `Next` column).

---

## On a date — the diary

`docs/MAINTENANCE_CALENDAR.md` is the diary: every job with a deadline, each with an earlier
**warning date**. Put the warning dates in your own calendar. The ones that come round every year:

| When | Job |
|---|---|
| **February** (live by early March, when the new tax year's first payslip period starts) | The Pay Calculator's new tax year |
| **When an RMT pay award lands** | New rates and pension figures, from the real payslip |
| **Before 6 April** | Tax, National Insurance and student loan thresholds |
| **Each November** | Check gov.uk for any extra bank holiday |
| **Every 0.10 version** | Re-stamp the versioned documents (a test refuses the release until it is done) |

---

## When people change

Ask Claude to run the matching command; each is an ordered checklist.

| Change | Command | The step people get wrong |
|---|---|---|
| A new starter | `/new-starter` | Set up their account only after the roster change has deployed |
| Somebody leaves | `/leaver` | Upload their **final roster PDF first** — once they are hidden, the import no longer knows their name |
| A change of grade | — | `OPERATIONS_REFERENCE.md` → "A member changes grade" |
| A change of name on the roster | — | `OPERATIONS_REFERENCE.md` → "Changing a member's roster name" |
| A login for somebody not on the roster | — | `OPERATIONS_REFERENCE.md` → "Adding an Other Staff login" |
| A new leave sheet from the clerks, and every January | `/al-workbook` | Ask it for a **leave file**, then give that to Operations → **Annual Leave sheet**. For a question about one person: some real leave never shows in the sheet's calendar grid |

---

## Things only you can do

These need your Google, Firebase or GitHub account, so Claude cannot do them for you.

- **Adding a web address the app is served from:** add it to the Firebase API key's allowed websites
  (Google Cloud → APIs & Services → Credentials) **and** to the app's own list in the same change.
  Missing it breaks every sign-in with no clear error. `CLAUDE.md` → "Project identity".
- **Secrets** (the Huddle password, the Anthropic key, the notification key) live in Firebase Secret
  Manager. Never paste one into a chat or a file.
- **Turning off the GitHub Pages address** — the app has not opened there since 18 December 2026, and the
  address closes on Thursday 31 December 2026 (your decision, 26 December 2026), so Pages goes off on 1 January. All that is
  still used there is the way to move old Pay Calculator figures, so remind anyone who still has some before then. `OPERATIONS_RARE.md` → "The Pages mirror — closed".
- **Practise bringing a backup back** (not done yet; about an hour): `RECOVERY_RUNBOOK.md` → "6. The RESTORE DRILL".
- **Two security settings still to make**, in Google Cloud and Firebase: `ROADMAP.md` → "Two security jobs only the owner can do".

---

## Where everything else lives

| You want | Open |
|---|---|
| What a file is | `docs/FILE_INDEX.md` |
| Why something is the way it is | `docs/DECISIONS.md`, or the file's own opening comment |
| What is still limited or deferred | `docs/KNOWN_LIMITATIONS.md` |
| What might come next | `docs/ROADMAP.md` |
| The regular jobs in detail | `docs/OPERATIONS_REFERENCE.md` |
| How an upload works, when one has gone wrong | `docs/UPLOADS_REFERENCE.md` |
| A job that comes up a few times a year | `docs/OPERATIONS_RARE.md` |
| Bringing the new CEA link in | `docs/NEW_LINK_START.md` |
| When things go badly wrong | `docs/RECOVERY_RUNBOOK.md` |
| The rules Claude follows | `CLAUDE.md`, and `.claude/rules/` for each part of the app |
