# Operations — needed now and then, or once

*Not version-stamped; not a runtime asset.*

The jobs and settings that come up a few times a year or are already done: each says when it is needed. The regular jobs are
`OPERATIONS_REFERENCE.md`; what to do when something is broken is `RECOVERY_RUNBOOK.md`.

---

## Document links — replacing every old copy

Every Huddle, Circular and Newsletter file has a permanent download link (`storageUrl`) carrying a key:
whoever holds a copy — a browser's history, a forwarded message, Microsoft's Word viewer — opens the file
with no sign-in (ARCHITECTURE.md EXC-007). **Operations → Document links** gives every file a new key, and
every old copy stops working at once. Staff notice nothing: the app opens documents through a 15-minute
link signed from the file's PATH, and each record is moved onto the new key before the old one goes. The
owner asked for one run when it was built (12 Nov 2026, DECISIONS.md) and made it on 27 Nov 2026
(ARCHITECTURE.md EXC-007).

**When:** a document link has been shared somewhere it should not be — or on a schedule, if one is ever
wanted (AUTH_AND_SESSIONS.md → "The document files (E6)").

**How:**
1. Operations → **Document links** → **Check the links**. This only counts: files in use; documents whose
   stored link no longer opens their file (a run mends each); older files no record uses (their link is
   switched off; the file is never deleted); documents whose file is gone; and stored links it cannot
   read. An unused file from the last day keeps its link (its document may still be saving); a check the
   next day offers it.
2. **Replace the links**, then confirm.

| The card says | It means | Do |
|---|---|---|
| Done. N files have new links | every old copy of those links is dead | nothing |
| N files couldn't be changed, and their old links still work | a write failed; each such file stopped at the step it reached, its stored link still working | press Replace again — safe |
| N files changed while this ran | an upload, or a run in another tab, landed mid-run; those files were left alone | Check again, and Replace if it is offered |
| N documents' links no longer open their files | each stored link names a key its file no longer carries — a document saved after a run had taken its file's key away. Staff still open the document through the app's 15-minute link; only the fallback is broken | press Replace — a run gives each one a working link |
| N documents whose links no longer opened their files now have working links | the run moved each of those stored links onto its file's new key | nothing |
| N files from the last day aren't used by the app, so their links were left working | an upload may still be saving the document that names them; a run takes the key only from an unused file at least a day old | Check again tomorrow, and Replace if it is offered |
| N files are left as they are, old links and all | a stored link this cannot read may open them, and touching them could break it | the unreadable links need looking at in a session; the card cannot fix them |
| N files couldn't be checked, so it isn't known yet whether there is anything to replace | the check could not read those files' keys; nothing changes on a check | Check again in a minute |
| It isn't known whether it finished | the answer was lost — a timeout, or the platform's own error | press Replace again — safe |
| Couldn't read the documents, so nothing was changed | the records or the file listing could not be read | try again in a minute |
| Couldn't replace the links: the request was never sent | the page could not get the admin's sign-in token, so nothing left it | check the connection, then press Replace again |
| Couldn't check the links: the server answered 404 | `rotateDocumentLinks` is not deployed | check the latest "Deploy Firebase Functions" run, then Check again |

**Why pressing it twice is safe:** a run only issues fresh keys and moves each record onto its file's
newest one; every key write is a compare-and-set against the file as read, and a record moves only while
its link is exactly the one read, so a run cannot overwrite an upload or another run. A refused write is
read back before it is called a change. The rules: `functions/doc-link-rotation.js`. **Logs:** one
counts-only line per run in the `rotateDocumentLinks` function log.

## When "Deploy Firebase Functions" fails at "Audit production dependencies"

The Functions deploy refuses to ship while `npm audit --omit=dev` in `functions/` reports a high or
critical advisory (`scripts/audit-functions-deps.sh`). It can fail on a day nothing changed, because
advisories are PUBLISHED against packages already installed. Nothing deploys, so the live functions stay
on the previous release; Hosting is unaffected.

**The fix:** in `functions/`, `npm audit fix --omit=dev` (never `--force`, which can downgrade a major),
check the lockfile diff is patch or minor releases only, run `npm run test:functions`, bump the version
(CI counts `functions/package-lock.json` as served) and merge. The deploy re-runs on the merge.

## Merging to `main` — what gates a release

**`main` requires no checks before a merge** (`ARCHITECTURE.md` → EXC-008): each deploy runs its own gate
before it releases anything, but a merge can skip what only the pull request's CI checks.

**The owner's GitHub settings — none can be made from the repository.** Steps 2 and 3 were made on 10 November
2026; step 1 is still open.

1. **Require the checks on `main` — still open.** GitHub → the repo → Settings → Rules → Rulesets → New
   branch ruleset. Target the default branch. Turn on **Require status checks to pass** and **Require
   branches to be up to date before merging**, and add the checks from a recent pull request run:
   `version`, `unit`, `nodeps`, `functions`, `rules`, `csp`, `signed-in` and every `smoke` entry (five:
   `smoke (chromium, 1/3)` to `3/3`, and `smoke (mobile-chrome, 1/2)` and `2/2`). `signed-in` is one
   check for both phone engines. Leave out `guard` (it decides whether the others run) and `visual` /
   `visual-webkit` (report-only by design). Whether the iPhone's `webkit (mobile-safari…)` entries gate
   merging is your call: the deploy runs a few Safari tests, not that lane (DECISIONS.md → "A few Safari
   tests gate the release"). **Never add the desktop `webkit (webkit, n/5)`
   checks**, nor `webkit-changed` (it runs on pull requests only): the first run only nightly
   on `main` (`webkit-nightly.yml`), never on a pull request, so a required one would never report and would
   block every merge.
2. **Require approval for outside contributors — made 10 Nov 2026.** Settings → Actions → General →
   "Approval for running fork pull request workflows from contributors" → **Require approval for all
   external contributors**.
3. **Switch the Pages source — made 10 Nov 2026.** Settings → Pages → Build and deployment → Source:
   **GitHub Actions** (the mirror, below).

**What it means for a release.** The deploy's gate jobs are `check`, the five `smoke` shards, `csp`,
`signed-in` (Android Chrome) and `safari` (the iPhone's engine); the slowest is a `smoke` shard, about 7
minutes. When the pull request's own run passed the first four on the identical tree, they stand aside and
the deploy waits for `safari` alone (3m 57s on the first release to run it, v26.31 on 18 November 2026, whose
whole deploy took 6m 29s). `safari` never stands aside. The deploy's `tested` job says which way it went. A
docs- or tests-only push releases nothing; a failed gate leaves the previous release live, and the
`deploy-failure` issue says so. Merging with the `webkit` jobs red and the rest green is designed behaviour, unless step 1
above is ever made to require them.

**When a deploy fails.** It does not retry itself: staff stay on the previous release until somebody acts.

- **Who notices:** the `deploy-failure` issue (`.github/actions/report-deploy-failure`), setup failures and timeouts
  included (`workflow-hygiene.test.mjs`). An outage that takes down `checkout` or that action takes the report with it.
- **If a unit test failed that had passed on the pull request, pull the log promptly** — the one chance to name it
  (it happened once, in August 2026, and the test was never named) — then run the workflow on `main` (Actions → Run workflow).
- **Run it by hand too when a documentation-only commit** (`paths-ignore`) would otherwise leave production stale: a
  re-run of an old run stops itself once a newer one exists.
- **Decision:** the gate's `npm run check` stays single-shot. A retry would hide a flake and give an intermittent product
  bug a second chance to reach staff. Playwright retries once in CI and reports it as `flaky`.

## The Pages mirror — closed, and what it still serves

**Closed after Thursday 17 December 2026** (owner, 16 Dec 2026: "close 17 Dec"). Since local midnight starting
Friday 18 December, `mirror-gate.js`, first in the head of every app page and guide, sends every device at
`https://garethdavidmiller.github.io/roster-app/` — phones, tablets, computers and the installed app — to
`moved.html` (“We’ve moved”), whose button opens the same page at `myb-roster.web.app`, with the steps for that
device. At the main address `moved.html` sends anyone straight back to the page they asked for. The rules:
`mirror-gate.js`'s header; tested by `mirror-gate.test.mjs`, `e2e/mirror-gate.spec.js` and `npm run test:live`.

**No notifications** (owner, 19 Dec 2026). A device subscribed at the mirror is unsubscribed by the mirror's
own service worker the next time it updates (a push is itself an update check, so at most one more arrives
there), and the server then deletes that dead record. The main address keeps its notifications.
`.claude/rules/notifications.md` → "The Pages mirror takes no notifications".

**What it still serves:**

- **The Pay Calculator's one way through.** A browser holding Pay Calculator figures at the mirror is told so
  on `moved.html` and offered `paycalc.html?keep=pay` there, to save a backup (💾 Move Your Pay Data):
  storage belongs to an address, so those figures would otherwise be stranded. Until a copy is made there, saving
  one is that page's main button.
- **Who still comes in this way** (owner, 23 Dec 2026). The page's button adds `from=old` (`from=old-pay` while
  no copy of the figures there is known to be saved: a download counts once the member taps **I’ve got the file**), and the Calendar's install notice then opens again, naming what is left behind
  (`old-address.js`).
- **Every committed file, `docs/` included** — which nothing in the app reads any more: the New link page's
  pack PDFs moved to Firebase on 20 Dec 2026 (`newlink-pack/`; NEW_LINK_START.md).

**How it is published.** `deploy-mirror.yml` publishes only the commit a SUCCESSFUL "Deploy Firebase Hosting"
run released (a fork's look-alike run is refused), proves the live mirror serves that version, and reports a
failure on the shared `deploy-failure` issue. It stands down if Pages is switched back to building from the
branch, which is what the root `.nojekyll` is for. By hand: Actions → "Deploy GitHub Pages mirror" → Run
workflow, from `main`; it publishes the newest commit Hosting released, never main's tip.

**Turning Pages off — on 31 January 2027** (owner, 23 Dec 2026). In one change, in this order:

1. **Turn off Pages** (Settings → Pages) and delete `.github/workflows/deploy-mirror.yml` and `.nojekyll` in
   the same change (the workflow fails, by design, when it cannot read the Pages setting).
2. **Remove the address** from the API-key referrer allowlist (`garethdavidmiller.github.io/*`) and from
   `ADMIN_FUNCTION_ORIGINS` (`functions/index.js`). The CSP does not name it. **Leave `myb-roster.firebaseapp.com` in the
   CSP**: the New CEA Link PDFs are read from there.
3. **Delete who came in that way**: `old-address.js` and its callers, `OLD_PAY_SAVED`, and the install notice's
   words for somebody who did (`old`, `install-notice.js`).

**Silent if forgotten:** Pay Calculator figures still at the mirror go with it, so the Move Your Pay Data
way through should have had its use first.

## The staff PIN (retired)

**Retired 23 Nov 2026 (owner)**; the three releases have shipped and the owner's manual steps were done on 26 Nov
2026 (DECISIONS.md → "The staff PIN retired"; the steps: `git show 7823f9953:docs/archive/OPERATIONS_REFERENCE.md`).
The Calendar opens only to somebody signed in under their own name; somebody with no roster gets an Other
Staff login (OPERATIONS_REFERENCE.md → "Adding an Other Staff login"). **Keep** `roles/iam.serviceAccountTokenCreator` on the runtime
service account: `getDocumentUrl` needs it. Turning off Anonymous sign-in, the one optional step left: KNOWN_LIMITATIONS.md
→ "The member claim". `calendar-viewer-parity.test.mjs` keeps every piece of the PIN from coming back. **Never write the
PIN's value anywhere** — not in a doc, a commit, a ticket or a test.

## "The app looks different" — the new design

The design (Satin) is on **every device** and cannot be turned off (owner, 13 December 2026). Nothing anybody has recorded
changed with it. The previous design is out of the code; it is kept for good at the tag `legacy-design-final`, and what
bringing it back would take is `docs/archive/legacy-design/README.md`.
