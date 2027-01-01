# RECOVERY_RUNBOOK.md

*Backup, rollback and disaster-recovery procedures for the Marylebone Roster app.
Not version-stamped; not a runtime asset. Owner-facing operational doc.*

---

## Read first

**In an incident:** find your symptom in the **Quick reference** at the end, then its playbook below.

**The golden rule:** the fastest recovery is almost always a **rollback** (Rules and Hosting keep previous versions you can go
back to in seconds; Functions go back by reverting and redeploying, playbook E) or a **manual re-entry** of a single record —
*not* a full database restore. Reach for a full restore last.

**Every command runs against the live project `myb-roster`.** Commands that only *read* or *export* are safe to rehearse.
Commands that *import*, *restore*, *delete* or *deploy* change live data or the live site: read the whole step first, and
never run an `import`/`restore` into the live database without understanding that it can **overwrite** current documents.

"Before you need it" is the backups and safety nets that only help if they were on *before* the incident.

---

## Project facts (where everything lives)

| Thing | Value |
|-------|-------|
| Firebase project ID | `myb-roster` |
| Region | `europe-west2` (London) |
| Firestore database | `(default)` |
| Firestore collections | **Read them from `firestore.rules`** (`grep -n '^    match /' firestore.rules`): every one is a collection to scope, and a hand-kept list silently omits whole features. Losing `alUploads` makes the next annual-leave upload behave like the first, with no memory of leave an earlier Save brought in and the app has since cancelled; losing `errorLogNotice` costs nothing (the next check starts afresh). What each collection holds: `DATA_MODEL.md` |
| Storage paths | `huddles/…`, `circulars/…`, `newsletters/…` |
| Cloud Functions (europe-west2) | **Read them from `functions-surface.test.mjs`**, which pins the whole deploy surface in CI |
| Live site | `https://myb-roster.web.app` (Firebase Hosting). The only address: the GitHub Pages mirror was switched off in January 2027 |
| Deploy mechanism | GitHub Actions via Workload Identity Federation → `github-deploy@myb-roster.iam.gserviceaccount.com`. Workflows: `deploy-functions.yml`, `deploy-hosting.yml`, `deploy-rules.yml` |
| Source of truth for a rollback | this git repo — `main` is what deploys |
| **IAM prerequisite for `getDocumentUrl`** — KEEP it | The Cloud Run runtime service account — currently `532910998075-compute@developer.gserviceaccount.com` — must hold **`roles/iam.serviceAccountTokenCreator` on itself**, and `iamcredentials.googleapis.com` must be enabled. The Admin SDK cannot sign locally (`getSignedUrl`); it calls the IAM Credentials API. **Gen-2 does not grant this by default and nothing in the repo can enforce it.** Re-apply it if the runtime service account changes, if the function is given its own service account, or if the project is rebuilt (the command is §5b below). |

**Tools:** the **Firebase CLI** (`npm i -g firebase-tools`, then `firebase login`) and the **gcloud CLI**
(`gcloud auth login`, `gcloud config set project myb-roster`) on your own computer. Most rollbacks can be done from the
**Firebase Console** with neither, and are fastest there.

> CLI flags drift between tool versions: confirm the exact flags against `gcloud firestore --help` / `firebase --help` before
> running a command live.

---

## Before you need it — set these up now

These are the difference between "restored in minutes" and "gone". None exist by default.

**Where it stands** (verified 19 Sep 2026): PITR **on**, a backup schedule **on**. Not done: **nobody has tested a RESTORE**
(section 6), and section 3's portable export is not set up.

**Whether they stay on is ASKED weekly** by `.github/workflows/backup-check.yml` (and on demand, `workflow_dispatch`): it
comments on the `deploy-failure` thread when EITHER is definitely off. It is READ-ONLY and never turns anything on: that has
a cost and is the owner's call. An "unknown" (its account may not hold `datastore.backupSchedules.list`) is reported as an
unknown, never as an absence.

### 1. Point-in-Time Recovery (PITR) — **ON since 19 Sep 2026**

PITR lets you read the database *as it was* at any minute within the last **7 days**: the answer to "someone deleted a
record an hour ago". To turn it on:

- Console: **Firestore → Backups** (or the database settings) → enable **Point-in-time recovery**.
- CLI:
  ```
  gcloud firestore databases update --database='(default)' --project=myb-roster --enable-pitr
  ```

To read the database at any moment in the window: playbook A step 2 (`--snapshot-time`).

### 2. Scheduled Firestore backups — **ON since 19 Sep 2026**

**Managed backups** run on a schedule and keep restorable copies for up to 14 weeks. Separate from PITR.

```
gcloud firestore backups schedules create \
  --database='(default)' --project=myb-roster \
  --recurrence=weekly --day-of-week=SUN --retention=14w
```

Restores go to a **new** database (you can't overwrite `(default)` from a backup) — see the
restore section. List/inspect with `gcloud firestore backups list`.

### 3. Keep a portable weekly export in Cloud Storage

Native backups live inside Firestore. An **export to a GCS bucket** is a copy you own and can inspect or import selectively.

- Create a bucket once (same region): `gsutil mb -l europe-west2 gs://myb-roster-backups`
- Manual export (safe, non-destructive — rehearse this one):
  ```
  gcloud firestore export gs://myb-roster-backups/$(date +%F) --project=myb-roster
  ```
- For this team, a **weekly manual export** on a calendar reminder is enough.

### 4. Know the git rollback points

Everything that deploys comes from `main`. For any bad deploy: revert `main` to the last-known-good commit and let the
workflow redeploy. The Console's own version history (Rules, Hosting) buys time meanwhile. Keep the repo cloned locally so you
can `git revert` in an emergency — and `git pull` it before you deploy anything from it: `firebase deploy` uploads the folder
it runs in, so an old clone puts old code live.

### 5. Rehearse once

Three safe things, done once so they're not new under pressure:
- Run a manual Firestore export (#3) and confirm files appear in the bucket.
- Open **Firebase Console → Hosting → release history** and find the "Rollback" control.
- Open **Firestore → Rules → history** and find the rollback control.

### 5b. The document-signing grant — one command, and nothing works without it

`getDocumentUrl` hands staff a 15-minute URL for the Huddle, Circular or Newsletter. Signing it requires the runtime service
account to be able to sign AS ITSELF:

```
gcloud iam service-accounts add-iam-policy-binding \
  532910998075-compute@developer.gserviceaccount.com \
  --member="serviceAccount:532910998075-compute@developer.gserviceaccount.com" \
  --role="roles/iam.serviceAccountTokenCreator" --project=myb-roster
```

That is the runtime service account in the project-facts table — the default Compute account, not an `@myb-roster.iam` one.

**Without it the endpoint answers 503 on every call, and nobody notices:** the client treats 503 as "use the stored URL", so
documents keep opening on permanent links. Check the Functions log for
`signing failed — is serviceAccountTokenCreator granted?` after deploying.

### 6. The RESTORE DRILL — the owner's steps

**Not done yet**, so nobody knows a backup can be brought back. The practice copies one into a spare database beside the real
one, looks at it, and deletes it. Written for Gareth to follow; checked against Google's own instructions but not yet run.

**Before you start**
- Use your own computer, not a phone or a station PC. Sign in as the Google account that owns `myb-roster`.
- Allow an hour on a quiet day. Most of it is waiting: Google does not say how long a restore takes.
- Google charges by the backup's size, listed at about $0.20 for each GB (the London price was not confirmed).
- The app stays up and nobody notices: it only ever reads the real database, called `(default)`.

**⚠️ Two rules.** Never change or delete anything in **`(default)`**. And the job isn't finished until the
spare is deleted, because it is a second copy of everybody's data. If a screen looks different, stop and ask.

1. **Find the newest backup.** Open <https://console.cloud.google.com/firestore/databases?project=myb-roster>. On
   the `(default)` line, under **Scheduled backups**, choose **View backups**. Write down the newest one's date and time.
2. **Choose two things to look for**, in the app: one shift change or leave day saved **before** that time, and
   one saved **after** it. Write down the name, the date and what it says.
3. **Start the restore.** On that backup's line, open the **⋮** menu and choose **Restore with Cloud Shell**. A black
   panel opens with a command typed in. Change only `ID_OF_NEW_DATABASE`, to `restore-practice`. It should read:
   ```
   gcloud firestore databases restore \
     --source-backup=projects/myb-roster/locations/…/backups/… \
     --destination-database=restore-practice
   ```
   Check that the last part says `restore-practice`, press Enter, say yes if it asks to authorise, and write down the time.
   *No such menu?* This lists the backups, so the command can be typed by hand with the name it gives:
   ```
   gcloud firestore backups list --project=myb-roster --format="table(name,snapshotTime,state,stats.sizeBytes)"
   ```
4. **Wait for it to finish.** Run this every few minutes until it says `SUCCESSFUL`, then write down the time. If it says
   `FAILED`, copy the message and go to step 6.
   ```
   gcloud firestore operations list --database=restore-practice --project=myb-roster
   ```
5. **Look, and change nothing.** In the Firebase console open **Firestore**, and choose `restore-practice` in the list of
   databases at the top. Check the name again before you go on.
   - Open `overrides` and filter `memberName` to the name you wrote down. The **earlier** change should be there and match.
   - The **later** change should **not** be there. If it is, this isn't the backup you think it is.
   - Open `alAllowances` and `staffContact`. Both should have entries in them.
6. **Delete the spare.** Read the name twice before pressing Enter, then answer `y`:
   ```
   gcloud firestore databases delete --database=restore-practice --project=myb-roster
   ```
   Then make sure only `(default)` is left:
   ```
   gcloud firestore databases list --project=myb-roster --format="value(name)"
   ```
7. **Tell Claude:** the backup's date, how long it took, whether both checks came out right, anything that looked different
   from these steps, and that the spare is gone. No names or screenshots of the data. Claude then corrects these steps, and
   closes the row in `MAINTENANCE_CALENDAR.md` and `KNOWN_LIMITATIONS.md` → "No restore has ever been TESTED".

**For a session helping with this**
- It has to be the owner: there is no Google Cloud credential outside GitHub Actions ("The deploy identity", below). A
  narrower account needs `roles/datastore.backupsViewer` and `roles/datastore.restoreAdmin`, and more to delete the spare.
- The spare is shut to phones and browsers: Google's default rules for a new database name refuse them all. So use a
  name never used here before, because an old name keeps its old rules.
- **Nothing is copied back into `(default)` in the practice.** For one lost record the real repair is to read it in the spare
  and enter it again in the app (playbook A), which needs no rehearsal.
- **It proves the managed backup only**: not PITR, not the portable export (section 3), and not losing the whole database.

---

## Incident playbooks

### A. A shift / annual-leave / absence override was deleted or set wrong

**Symptom:** a day shows the wrong shift, or a booked leave/absence vanished.

1. **If you know what it should be — just re-enter it.** This is the normal, fastest fix:
   Admin → **Change a Shift** (or the AL / Absence card) → set the correct value → save.
   If you ever copy a record back by hand instead, keep its ORIGINAL id (`m_<date>_<encoded name>`, `manualOverrideId`,
   override-id.js): a manual record under a random id is the duplicate that counts a day of leave twice.
2. **If you don't know the old value and PITR is on**, copy the database as it was before the change into a new one, and read
   it there. The time is UTC, a whole minute, and within the last 7 days:
   ```
   gcloud firestore databases clone --project=myb-roster \
     --source-database='projects/myb-roster/databases/(default)' \
     --snapshot-time=2026-07-11T09:00:00Z --destination-database=look-back
   ```
   Read the old `value` in the Firebase Console (pick `look-back` in the database list), re-enter it via Admin as in step 1,
   then delete the copy: `gcloud firestore databases delete --database=look-back --project=myb-roster`.
3. **Never** import a whole snapshot back into the live database to fix one override — it
   would overwrite everyone else's newer changes.

### B. A bad roster PDF was uploaded

**This one mostly self-heals.** Re-uploading the correct roster for the same week **removes the stale imported overrides
(`source: 'roster_import'`) and re-applies the corrected ones**. Manual changes are preserved and surface as conflicts.

1. Re-upload the **correct** PDF for the same week via Operations → **Weekly Roster**.
2. Review the changes — only the days that differ are listed; on a conflict choose **Keep saved**
   or **Use new roster**. Save.
3. If a wrong value was already *manually* re-saved on top, fix that day via **Change a
   Shift** (playbook A).
4. Only if the correct source PDF is unavailable *and* PITR is on: read the affected days in a copy from before the
   upload (playbook A step 2), then re-enter them.

### C. A Link Design was lost or corrupted

The designs are files in the `Linksdesigner` repository, so git is the way back. What was saved in the app's
old page can no longer be read by the app, and stays in Firestore until the owner deletes it (ROADMAP.md).

### D. A Circular / Newsletter / Huddle won't open or has the wrong metadata

Each document is a Firestore doc (`circulars/{date}` etc.) **plus** a Storage file.

1. **File is fine, metadata wrong (wrong date, "Latest" showing the wrong one):**
   re-upload the file for the correct date via Operations — the upsert overwrites the doc.
2. **Storage file missing but Firestore doc points at it (or vice-versa):** re-upload the
   original file; the upload writes both sides fresh.
3. **Auto-prune caught up with it:** Huddles keep **3 months**, Circulars/Newsletters keep
   **6 months**, then both the doc and the file are deleted on purpose. That's not a fault —
   re-upload if it's still needed.
4. A DOCX that downloads instead of opening is expected on some setups (Word opens via Microsoft's Office Online viewer);
   prefer **PDF** uploads for Circulars/Newsletters.

### E. A Cloud Functions deploy broke something

**Symptom:** Huddle ingest, roster parsing, or account setup stops working after a deploy.

1. **Revert the commit and let the workflow redeploy:**
   ```
   git revert <bad-commit-sha>
   npm run bump next           # the revert put the old version number back
   git commit -am "Bump after revert"
   git push origin main        # triggers deploy-functions.yml
   ```
   Watch the Actions run to green. **If `main` carries the status-check ruleset**
   (OPERATIONS_RARE.md → "Merging to main", step 1 — still open), a
   direct push is refused unless you are on its bypass list: push the revert to a branch and merge
   it as a pull request once CI passes. The same applies to every `git push origin main` below.
2. **Emergency local redeploy** (if Actions itself is the problem), only from a checkout of today's
   `main` with step 1's revert in it — `git pull` first, because `firebase deploy` uploads the
   `functions/` folder it runs in, and reads it with its packages in place:
   ```
   (cd functions && npm ci)
   firebase deploy --only functions --project myb-roster
   ```
3. Check function logs to confirm recovery: **Console → Functions → Logs**, or
   `firebase functions:log`.
4. Secrets (`HUDDLE_SECRET`, `ANTHROPIC_API_KEY`, `VAPID_PRIVATE_KEY`) live in Firebase Secret Manager — a deploy doesn't wipe
   them; a broken function is almost always code, not secrets.

### F. A Firestore / Storage Rules deploy locked people out (or opened access)

A bad rules change can silently break every write, or over-expose data. This is the **fastest** thing to roll back.

**First: is it the rules at all?** If members are denied everywhere after a CLAIMS change (a new
claim required, a tier moved), that is a claim problem and a rules rollback is the wrong tool. Run
Operations → Staff Login Accounts → **Set up accounts**, read its ❌ "Failed" and 🔁 "Reset to the
default password and signed out" lines and the account audit beneath it, then let tokens refresh
(within an hour, or at once via a `CLAIM_EPOCH` bump). **Never roll the rules back past v24.23** (the member-claim binding): anything
older believes a `name` any anonymous session can give itself.

1. **Console rollback (seconds, no deploy):** **Firestore → Rules → (version history)** →
   pick the immediately previous version → **Rollback**. Same for **Storage → Rules**.
2. **Then revert in git, every time** (it goes through the gated pipeline). `main` still holds the bad rules, and the next
   change to a rules file or `firebase.json` would deploy them again:
   ```
   git revert <bad-commit-sha>
   npm run bump next           # the revert put the old version number back
   git commit -am "Bump after revert"
   git push origin main        # triggers deploy-rules.yml (rules tests gate it)
   ```
3. Re-run `npm run test:rules` locally before any forward fix.
4. **Auth silently failing everywhere but rules look fine?** Check the **API key referrer
   allowlist** (GCP Console → APIs & Services → Credentials) — a missing domain makes every
   Firebase Auth call fail, and nothing on screen names the cause: a typed sign-in says only
   "Couldn’t sign you in. Try again — if it keeps happening, ask the admin." It must include `myb-roster.web.app/*`,
   `myb-roster.firebaseapp.com/*`, and, until 20 April 2027, `garethdavidmiller.github.io/*`.

### G. A Hosting deploy broke the live site (blank page, CSP error, 404)

**The trap:** your own installed phone looks fine **even when the live site is completely broken**. Always verify in a **fresh
private window** (no cache, no SW): does `https://myb-roster.web.app` load *past* the splash
to the calendar, with no red console errors?

1. **Revert the commit, bump, and let `deploy-hosting.yml` redeploy** — E's four commands. Without the bump the revert
   puts the old version number back, and a phone that already holds that version's cache is never given the fix.
2. **Hosting rollback (fastest, `myb-roster.web.app` ONLY):** **Console → Hosting → release history →
   Rollback** to the previous release — a stopgap while the revert deploys, never the whole fix.
   (There is **no `firebase hosting:rollback` CLI command** — the Console button is the rollback
   path. The nearest CLI equivalent is `firebase hosting:clone` from a known-good preview channel,
   which only helps if one exists.) Verify the live URL afterwards.
3. After recovery, re-check the deployment health list in `CLAUDE.md` (the live-URL checks),
   especially if the change touched `firebase.json` (CSP/headers) or the Firebase SDK version.

### H. (retired) GitHub-mirror failover

There is no second address. The letters after it keep their names.

### I. Firebase / Google Cloud is having an outage

**Symptom:** everything is failing at once, across accounts, not tied to any deploy.

1. **Confirm it's them, not you:** check `https://status.firebase.google.com` and
   `https://status.cloud.google.com`.
2. **What still works:** the app is offline-first. Installed PWAs keep showing **cached**
   roster data, and reads of already-cached months keep working. A write made meanwhile is not
   promised: the SDK may queue it on that device until service returns, but a closed tab, a second
   tab (KNOWN_LIMITATIONS.md → "A second tab keeps no Firestore copy") or a save the app refuses
   offline loses it — so re-check the day's changes afterwards (step 4).
3. **What to tell staff:** "The roster app can't load new changes right now due to a Google
   service issue — your existing schedule still shows. Try again shortly." Nothing to fix on
   our side; do not redeploy or change rules chasing an outage.
4. When service returns, spot-check a write (save a test override and confirm it sticks) and
   re-run the deployment health checks.

### J. Restoring a lost admin claim

**Symptom:** Operations → Staff Login Accounts says *"Your sign-in on this device doesn’t have admin access"* after a fresh sign-in, or
every admin action answers 403 "admin claim required". The admin can still sign in; the account
has lost `admin: true`, which only `setupRosterAuth` stamps — and that endpoint itself needs it.

**The Firebase console cannot fix this.** It can disable, delete and re-password an account, but it
has no field for a custom claim; only the Admin SDK can set one.

1. **First find out why, or it comes straight back.** Set up accounts stamps the tiers from the
   DEPLOYED `functions/roster-members.json`. Check the name is in `CONFIG.ADMIN_NAMES`
   (`roster-data.js`) **and** in `roles.admin` there. If it is not, fix the roster, run
   `npm run generate:copies`, and wait for Deploy Firebase Functions — otherwise the next
   Set up accounts run takes `admin` away again and signs the account out.
2. **If another account still holds the claim**, sign in as it and press **Set up accounts**. Done —
   no script.
3. **Otherwise, a one-off Admin SDK script, run on your own computer.** You need the Google Cloud
   CLI, signed in for Application Default Credentials as an account with Firebase Authentication
   Admin (or Owner) on `myb-roster`, and `functions/node_modules` installed (`cd functions && npm ci`):
   ```
   gcloud auth application-default login
   node -e "console.log(require('./functions/auth-identity').nameToEmail('X. Surname'))"
   ```
   The second line prints the account address the app derives from the name, exactly as
   `nameToEmail` does. Save this **outside the repository** — it must never be committed — with your
   own name and that address in place of the placeholders:
   ```js
   // restore-admin-claim.cjs — one-off. Never commit it.
   const { initializeApp, applicationDefault } = require('firebase-admin/app');
   const { getAuth } = require('firebase-admin/auth');

   const NAME  = 'X. Surname';                   // exactly as written in CONFIG.ADMIN_NAMES
   const EMAIL = 'x.surname@myb-roster.local';   // what the nameToEmail line printed

   initializeApp({ credential: applicationDefault(), projectId: 'myb-roster' });
   (async () => {
       const user = await getAuth().getUserByEmail(EMAIL);
       const existing = user.customClaims || {};
       if (existing.member && existing.member !== NAME) throw new Error(`claimed for ${existing.member} — stop`);
       if (existing.calendarViewer) throw new Error('this is the shared staff PIN account — stop');
       // The admin tier exactly as claimsForTier stamps it: name and member, admin, and never manager beside it.
       const { manager, ...kept } = existing;
       const claims = { ...kept, name: NAME, member: NAME, admin: true };
       await getAuth().setCustomUserClaims(user.uid, claims);
       console.log('was', existing, '\nnow', claims);
   })().catch((e) => { console.error(e.message); process.exitCode = 1; });
   ```
   Run it with the repository's own copy of the SDK:
   ```
   NODE_PATH=<path to the repository>/functions/node_modules node restore-admin-claim.cjs
   ```
   The claim counts only on that address: at any other, the rules and every endpoint ignore it.
   `name` and `member` must both equal the roster name: the Firestore rules and every member
   endpoint believe a name only beside a `member` claim that matches it (AUTH_AND_SESSIONS.md).
   An account that already carries a claim is never taken back by Set up accounts (`mustReclaim`,
   `functions/member-identity.js`), so the claim set here is not undone as an outsider's.
4. **Sign out of the app and back in**, so the device's token carries the new claim, then press
   **Set up accounts** once: it re-stamps every tier from the roster, this one included, and its
   audit line should read clean. Delete the script.

---

### K. A secret has leaked, or must change

A function goes on using the OLD value until it is deployed again, so say **yes** when `firebase functions:secrets:set` offers to re-deploy.

- **`HUDDLE_SECRET`**: set a new one (UPLOADS_REFERENCE.md → Secret setup), and at once paste it into BOTH HTTP actions of the Power Automate flow. Until
  the two match, every Huddle is refused (401). Send a test Huddle.
- **`ANTHROPIC_API_KEY`**: make a new key at Anthropic, set it, re-deploy, then delete the old one there.
- **`VAPID_PRIVATE_KEY`**: never on its own. Its public half is typed in `functions/index.js` and `notif.js`, and everybody has to turn notifications on again.

---

## Restore from an export or backup (the last resort)

Use only when a record genuinely can't be re-entered by hand and PITR-read isn't enough.

- **Managed backup → restore to a NEW database, then copy across:**
  ```
  gcloud firestore databases restore \
    --source-backup=<backup-name> \
    --destination-database=roster-restore --project=myb-roster
  ```
  Read the recovered docs from `roster-restore` and re-create the specific ones you need in
  `(default)`. You cannot restore over a database that exists. **If `(default)` itself were gone**, Google's
  reference allows `(default)` as the destination, which should bring the app back without a code change. Never
  tried: check that page first, and check the rules and the backup schedule afterwards.

- **GCS export → import (DANGEROUS on the live DB):**
  ```
  gcloud firestore import gs://myb-roster-backups/<path> --project=myb-roster
  ```
  Import **overwrites** documents with matching IDs from the export and does **not** delete
  newer docs — so a whole-collection import rolls those documents back in time and can undo
  everyone's changes since the snapshot. Prefer importing into a **separate database** first,
  inspecting, and copying only the needed records.

**Rule of thumb:** restore *one record by hand* over restoring *a collection*, and restore a
*collection into a scratch database* over importing over the live one.

---

## The deploy identity (Workload Identity Federation)

**Deploys hold no standing key.** The three deploy workflows and the weekly backup check (`backup-check.yml`) authenticate with
short-lived GitHub OIDC tokens through Workload Identity Federation (`google-github-actions/auth`, pinned; the provider and
service account are written in each YAML — they are not secrets — except that the backup check may take its account from the
`BACKUP_CHECK_SERVICE_ACCOUNT` repository variable; in a deploy workflow only the `deploy` job holds `id-token: write`). The old
`FIREBASE_SERVICE_ACCOUNT` key is deleted, so no GCP credential exists outside GitHub Actions — which is why an agent session
cannot run the restore drill for you.

**As built:** pool `github-pool`, provider `github-provider`, project number `532910998075`, service
account `github-deploy@myb-roster.iam.gserviceaccount.com`. WIF resource names use the project
NUMBER, not the id. The Functions deploy also needs the gen-2 role set on that account (Cloud
Functions, Run, Build, Artifact Registry, Eventarc, Scheduler, Secret Manager, Service Account User).

**The one invariant any change must keep:** the provider carries the attribute condition
`assertion.repository == 'Garethdavidmiller/roster-app'`, and the `roles/iam.workloadIdentityUser`
binding is scoped to the same repository's `principalSet`. **Without the repository condition, ANY
GitHub repository could impersonate the deploy account** — a whole-project compromise.

### Tightening it — deploys from `main` only, and a read-only backup check (A7, owner step)

**What is open** (`SECURITY_RELEASE_PLAN.md` → the A7 row). The condition names the REPOSITORY and nothing else, so a workflow
on ANY branch can exchange its token for `github-deploy@`, which can replace the rules, the functions and the site: "deploy only
from `main`" is an `if:` inside each workflow, and a pushed branch controls its own copy. Branch protection does not help. And
the weekly backup check asks a read-only question as the deploy account.

The code side is done, and no workflow authenticates from anything but `main`, so the tightened condition refuses nothing that
runs today. Run in Cloud Shell, signed in as the project owner:

```bash
PROJECT=myb-roster
NUMBER=532910998075

# 1 · Deploys from main only. Keeps the repository condition (the invariant above) and adds the ref.
gcloud iam workload-identity-pools providers update-oidc github-provider \
  --project="$PROJECT" --location=global --workload-identity-pool=github-pool \
  --attribute-condition="assertion.repository == 'Garethdavidmiller/roster-app' && assertion.ref == 'refs/heads/main'"

# 2 · A read-only account for the backup check — two permissions, no document reads.
#     (roles/datastore.viewer would also read every document; do not use it here.)
gcloud iam roles create backupCheckReader --project="$PROJECT" \
  --title="Backup check (read-only)" \
  --permissions=datastore.backupSchedules.list,datastore.databases.getMetadata
gcloud iam service-accounts create backup-check --project="$PROJECT" \
  --display-name="Backup check (read-only)"
gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:backup-check@$PROJECT.iam.gserviceaccount.com" \
  --role="projects/$PROJECT/roles/backupCheckReader"
gcloud iam service-accounts add-iam-policy-binding "backup-check@$PROJECT.iam.gserviceaccount.com" \
  --project="$PROJECT" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github-pool/attribute.repository/Garethdavidmiller/roster-app"
```

Then, in GitHub: **Settings → Secrets and variables → Actions → Variables → New repository
variable**, name `BACKUP_CHECK_SERVICE_ACCOUNT`, value `backup-check@myb-roster.iam.gserviceaccount.com`.
The workflow falls back to the deploy account while the variable is unset, so the order above is safe.

**Confirm both:** run *"Are Firestore backups actually being taken?"* from the Actions tab on `main`
— its summary should name `backup-check@` and give a real answer rather than "could not check" — and
let the next deploy from `main` go through. A deploy that fails at "Authenticate to Google Cloud"
after step 1 means the condition was mistyped; re-run step 1 with the line exactly as above.

---

## Quick reference

| Symptom | First action | Where |
|---------|-------------|-------|
| One shift/AL/absence wrong or deleted | Re-enter it | Admin → Change a Shift |
| Bad roster upload | Re-upload correct PDF (self-heals imports) | Operations → Weekly Roster |
| Link design lost | `git log` in the `Linksdesigner` repository | git |
| Doc won't open / wrong date | Re-upload for the correct date | Operations |
| Bad Functions deploy | `git revert`, `npm run bump next`, push; only if Actions is down, `firebase deploy --only functions` from a pulled checkout of `main` with the revert | git / CLI |
| Bad Rules deploy | Console → Rules → Rollback to the previous version (seconds) — never past v24.23 — then revert in git | Firebase Console + git |
| Members denied everywhere after a claims change | Set up accounts (read its ❌ Failed and 🔁 Reset lines + audit), then wait ≤1h or bump `CLAIM_EPOCH` — not a rules rollback | Operations |
| The admin lost the admin claim | Playbook J — the console cannot set a claim; another admin's Set up accounts, or a one-off Admin SDK script | local + Operations |
| Broken live site (or the notice "App website — not loading") | Revert the commit and bump; Console → Hosting → Rollback is the stopgap | git + Firebase Console |
| Everything failing at once | Check status pages; wait; don't redeploy | status.firebase.google.com |
| Auth silently failing | Check API-key referrer allowlist | GCP → Credentials |
| Genuine data loss | A PITR copy (playbook A step 2) → read → re-enter by hand | gcloud |

---

## Related docs

- `CLAUDE.md` — deployment health checks, API-key referrer allowlist.
- `DATA_MODEL.md` — every collection's fields, which is what a hand-restored record must match.
- `UPLOADS_REFERENCE.md` — how the Huddle, the roster PDF and the documents get in; `OPERATIONS_REFERENCE.md` — accounts, resets
  and the Error Log.
- `AUTH_AND_SESSIONS.md` — the claim model and the sign-in design.
- `KNOWN_LIMITATIONS.md` — "The installed PWA masks live-site breakage".

---

## Tightening a read rule — the order is the whole safety story

The playbook for any change that TIGHTENS a read rule, proved by the staff PIN's rollout (its story:
`git show 28b217d0:docs/ROADMAP_HISTORY.md` → "The Calendar PIN rollout"). The step numbers are cited elsewhere, so they are
kept.

**Never deploy the rules first.** A client that cannot satisfy a tightened read rule shows every staff
phone a roster that is *wrong*, not obviously broken (the base roster with a "Couldn't update" chip).
**The three deploy workflows fire in parallel from one push**, so a merge carrying the function, the
client and the rules runs steps 2, 3 and 4 simultaneously. Ship them as separate pushes, and hold the
old rule open with a declared hold line that a parity test pins, so the hold cannot outlive the rollout quietly.

1. **Secrets — BEFORE the merge.** `firebase deploy --only functions` throws if any secret bound to a
   deploying endpoint has no version, and the check covers the WHOLE deploy: one unset secret ships no
   function code at all (the live revisions keep serving). Recoverable — set it, then Actions → Deploy
   Firebase Functions → Run workflow on `main` — but set it first.
2. **Merge; the server side goes live dark**, with the brakes on, proving the rest of the release on
   real devices while the feature is invisible.
2b. **Prove the SUCCESS path in production, by hand, BEFORE step 3.** Probes that stop short of the
   work (a `GET`, a deliberately wrong credential) prove nothing: a real failure passed both.
   Read the function log on failure; the known candidate is the IAM gap in the project-facts table.
3. **Client.** Release the client that can satisfy the new rule — hosting only, no rules change — and
   **let it soak** while the rule is still permissive, so a stale cached client keeps working.
4. **Rules.** Remove the hold line and its declared twin in the same commit; push with nothing else in
   it. From this moment an old cached client cannot read, and the rollback is this push's revert.
   **The soak decides go/no-go**, and it measures how many devices still run a client that cannot
   satisfy the rule — count from the version that actually carried it, not one rolled back. Pre-flight,
   in order: (1) Operations → App Speed → "A closer look" → By app version — the share of loads still
   older than the cutover (a month's aggregate, so pessimistic); (2) Operations → Usage → page views
   against the period before the client shipped — for an unauthenticated surface the only soak signal
   there is, because a failure never reaches the Error Log; (3) the function's own log; (4) a green
   rules deploy path. **Be free to postpone.**
5. **Verify in production**, in a fresh private window and then on a phone and at office-desktop
   width: every path the rule now guards, including a reload, a sub-page that must demand a member
   sign-in, and a browser close. A person, not a job, for step 2b's reason.

**The mixed-version window at step 4** is one page load wide: the service worker claims on activate
and reloads, so a device is on the new client by its next open, and within that load an old client
shows the base roster plus "Couldn't update — try again". Step 3's soak keeps it to one load.
