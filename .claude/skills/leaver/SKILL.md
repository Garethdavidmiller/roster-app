---
name: leaver
description: Full ordered checklist for offboarding a staff member who is leaving. Invoke this skill when the user says somebody is leaving, has left, is a leaver, or asks to remove/disable a staff member.
---

# Leaver checklist

**Every individual step here is obvious; the sequence is not**, and two of them do damage in the
wrong order. Work down the list in order.

**This is the ONE home of the procedure and its reasoning** (19 Dec 2026); `OPERATIONS_REFERENCE.md` →
"Removing a staff member" only points here, and keeps what the Set up accounts result lines mean. A
second copy of an argument is how one of the two goes quietly wrong.

Ask for the **leaving date** first, and do not run steps 2–5 before it: a member disabled early
cannot open their own roster on their last week.

---

- [ ] **1 · Upload their final roster PDF** — Operations → Weekly Roster, covering their last
      working days. **Before step 2**, because `hidden` also drops them from the parser's name lists
      and a later import then reports their row as `missingMembers` — the same advisory a genuine
      absence produces, so the week imports looking complete with nobody on their line.

- [ ] **2 · `hidden: true`** on their `teamMembers` entry in `roster-member-data.js`. Never delete the
      entry — there is no end-date field, `hidden` is what retirement looks like, and the record
      still has to resolve for their past shifts, and overrides.
      **Add no comment saying when or why they went**: the file is world-readable, comments included
      (`public-data-classification.test.mjs` fails on a date or a history note there).
      **A manager or clerk (`managerOnly`) is the exception: REMOVE their row.** Every active
      Management row already carries `hidden: true` (it keeps them off the Calendar's member
      selector), so `getMembersForGrade('Management')` does not filter on it: hiding one changes
      nothing, they stay in the deployed `activeMembers`, step 5 never disables them and step 6
      reads clean. Their rows hold no roster to resolve. Then step 2b for `CONFIG.MANAGER_NAMES`.
      **An Other Staff login (`otherStaff`) is the same exception, for the same reason: REMOVE the row.**
      It carries `hidden: true` too and is picked by its flag. It holds no role, so there is no step 2b.

- [ ] **2b · If they held a ROLE, remove them from it too** — `CONFIG.ADMIN_NAMES`
      or `CONFIG.MANAGER_NAMES` in `roster-data.js`. (The master admin: name the next one in
      `CONFIG.MASTER_ADMIN` too, somebody on `ADMIN_NAMES`.) Those two lists are
      **not filtered by `hidden`**, and `setupRosterAuth` unions every role-holder into the set it
      processes precisely so a leaver sweep can never disable an admin by accident. A manager
      left in one is therefore **immune to step 5**: they keep a working login, and the
      step-6 audit reports nothing, because as far as the server is concerned they are still active.
      `roster-data.test.mjs` fails while a leaver is still on either.

- [ ] **3 · `npm run generate:copies`, in the SAME commit.** Bump the version, push, and once
      it is on `main` **wait for Deploy Firebase Functions to finish green** — steps 5 and 6 read the
      *deployed* `roster-members.json`, and run before that the sweep finds nobody to disable and the
      audit reads clean, both against the old list, while the leaver's login keeps working. The
      leaver gone from the app's pages is not the sign: Hosting deploys separately.

- **4 · No longer a step** — it went with the Overtime page, archived on 4 December 2026. The steps
      keep their numbers.

- [ ] **5 · Disable the login.** Operations → Staff Login Accounts → tick *"Disable accounts for
      anyone no longer on the roster (leavers)"* → **Set up accounts** → read the dry-run preview → **Confirm**. Until this runs
      their account still works, their surname default is still a valid password for it, and their
      phone still receives the staff notifications — the confirm also removes the push records the
      account owns (`releasePushForOwner`, `functions/push.js`); one older than owner-stamping cannot be
      attributed and goes when the push service retires it.

- [ ] **6 · Verify — do not skip this.** The block above that button should read **"Everyone on the
      roster has a login, and no leaver still has one."** If the leaver is still enabled it names
      them in red (*"1 leaver can still sign in — …"*), and the **Needs attention** strip at the top
      of the page carries a *Leavers still active* item until it is fixed. Every failure above this point is otherwise silent.
      If it says it **couldn't check**, that is neither answer — retry it, and do not read it as done.

---

## What this deliberately does NOT do

Their overrides, absences and AL **stay** (history has to keep resolving), their pay data was only
ever in `localStorage` on their own device, their `staffContact` work email stays unless they ask,
and the account is **disabled, never deleted**. Overrides are keyed by name, so past shifts, leave and
absences remain an accurate record.

## Returning staff

Reverse it — unset `hidden`, regenerate, deploy, then Set up accounts, which **re-enables** the
disabled account rather than creating a second one and re-applies their claim tier. **It never hands
it back as it was**: the password goes back to their surname default, every other device is signed
out, and the push records left on it are removed, exactly as an admin reset does — only then is it
enabled, and Set up accounts lists them under "Reset to the default password and signed out". So
tell them to sign in with their surname; the app then asks them to choose a new password. Until that
run, Reset refuses the account as disabled and says so. A returning secondment usually also wants
`startDate` and `noProRate: true`; see `/new-starter`.
