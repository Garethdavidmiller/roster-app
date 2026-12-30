# Operations — needed now and then, or once

*Not version-stamped; not a runtime asset.*

The jobs and settings that come up a few times a year or are already done: each says when it is needed. The regular jobs are
`OPERATIONS_REFERENCE.md`; what to do when something is broken is `RECOVERY_RUNBOOK.md`.

---

## Document links — replacing every old copy

Every Huddle, Circular and Newsletter file has a permanent download link (`storageUrl`) carrying a key: whoever holds
a copy — a browser's history, a forwarded message, Microsoft's Word viewer — opens the file with no sign-in
(ARCHITECTURE.md EXC-007). **Operations → Document links** gives every file a new key, and every old copy stops
working at once. Staff notice nothing. Last run by the owner on 27 Nov 2026.

**When:** a document link has been shared somewhere it should not be.

**How:**
1. Operations → **Document links** → **Check the links**. This only counts. An unused file from the last day keeps
   its link (its document may still be saving).
2. **Replace the links**, then confirm.

| The card says | It means | Do |
|---|---|---|
| Done. N files have new links | every old copy of those links is dead | nothing |
| N files couldn't be changed, and their old links still work | a write failed | press Replace again — safe |
| N files changed while this ran | an upload, or a run in another tab, landed mid-run; those files were left alone | Check again, and Replace if it is offered |
| N documents' links no longer open their files | each names a key its file no longer carries (saved after a run took it away). Staff still open the document through the 15-minute link; only the fallback is broken | press Replace |
| N documents whose links no longer opened their files now have working links | the run mended them | nothing |
| N files from the last day aren't used by the app, so their links were left working | an upload may still be saving the document that names them | Check again tomorrow, and Replace if it is offered |
| N files keep their old links | a stored link this cannot read may open them | the unreadable links need looking at in a session; the card cannot fix them |
| N files couldn't be checked, so it isn't known yet whether there is anything to replace | the check could not read those files' keys | Check again in a minute |
| It isn't known whether it finished | the answer was lost | press Replace again — safe |
| Couldn't read the documents, so nothing was changed | the records or the file listing could not be read | try again in a minute |
| Couldn't replace the links, so nothing was changed: the request was never sent | the page could not get the admin's sign-in token | check the connection, then press Replace again |
| Couldn't check the links: the server answered 404 | `rotateDocumentLinks` is not deployed | check the latest "Deploy Firebase Functions" run, then Check again |

**Why pressing it twice is safe:** `functions/doc-link-rotation.js`. **Logs:** one counts-only line per run in the
`rotateDocumentLinks` function log.

---

## When "Deploy Firebase Functions" fails at "Audit production dependencies"

The deploy refuses to ship while `npm audit --omit=dev` in `functions/` reports a high or critical advisory
(`scripts/audit-functions-deps.sh`). It can fail on a day nothing changed, because advisories are PUBLISHED against
packages already installed. The live functions stay on the previous release; Hosting is unaffected.

**The fix:** in `functions/`, `npm audit fix --omit=dev` (never `--force`, which can downgrade a major), check the
lockfile diff is patch or minor releases only, run `npm run test:functions`, bump the version (CI counts
`functions/package-lock.json` as served) and merge. The deploy re-runs on the merge.

## Merging to `main` — what gates a release

**`main` requires no checks before a merge** (`ARCHITECTURE.md` → EXC-008): each deploy runs its own gate
before it releases anything, but a merge can skip what only the pull request's CI checks.

**The owner's GitHub settings — none can be made from the repository:**

1. **Require the checks on `main` — still open.** GitHub → the repo → Settings → Rules → Rulesets → **New
   ruleset** → **New branch ruleset**. Name it anything, set **Enforcement status** to **Active**, and under Target
   branches choose **Include default branch**. Turn on **Require status checks to pass**, and add ONE check:
   **`everything passed`**. It waits for all the others (`e2e.yml`), so no other name is ever needed. Leave **Require
   branches to be up to date before merging** OFF: two sessions at work would keep sending each other back to the
   start, and the deploy tests what `main` really became.
2. **Require approval for outside contributors — made 10 Nov 2026.** Settings → Actions → General →
   "Approval for running fork pull request workflows from contributors" → **Require approval for all
   external contributors**.
3. **Switch the Pages source — made 10 Nov 2026.** Settings → Pages → Build and deployment → Source:
   **GitHub Actions** (the mirror, below).

**What it means for a release.** The deploy's gate jobs are `check`, the six `smoke` shards, `csp`,
`signed-in` (Android Chrome) and `safari` (the iPhone's engine); the slowest is a `smoke` shard, 10 to 15
minutes. When the pull request's own run passed the first four on the identical tree the same day, they stand aside and
the deploy waits for `safari` alone (about 4 minutes of 5). `safari` never stands aside. The deploy's `tested` job says which way it went. A
docs- or tests-only push releases nothing; a failed gate leaves the previous release live, and the
`deploy-failure` issue says so.

**When a deploy fails.** It does not retry itself: staff stay on the previous release until somebody acts.

- **Who notices:** the `deploy-failure` issue (`.github/actions/report-deploy-failure`), setup failures and timeouts
  included (`workflow-hygiene.test.mjs`). An outage that takes down `checkout` or that action takes the report with it.
- **If a unit test failed that had passed on the pull request, pull the log promptly** — the one chance to name it — then
  run the workflow on `main` (Actions → Run workflow).
- **Run it by hand too when a documentation-only commit** (`paths-ignore`) would otherwise leave production stale: a
  re-run of an old run stops itself once a newer one exists.
- **Decision:** the gate's `npm run check` stays single-shot. A retry would hide a flake and give an intermittent product
  bug a second chance to reach staff. Playwright retries once in CI and reports it as `flaky`.

## The website notice (the master admin's phone only)

Every half hour `watchSite` asks the app's own address for three pages and the scripts they start with. When they do not
load, twice, half a minute apart, the master admin's phone says `🔧 App website — not loading`; again each six hours it
lasts; and `🔧 App website — loading again` when it is back (owner, 26 December 2026). Installed phones open from their
saved copy, so nobody else would notice.

- **What to do when it comes:** open `https://myb-roster.web.app` in a private window. If it opens, wait for "loading
  again". If not: RECOVERY_RUNBOOK.md → Quick reference, "Broken live site".
- **What it cannot see:** a page that arrives and then sticks on its splash, or a refused sign-in. Those are
  `live-health.yml`'s, on GitHub, about three times a day.
- **Which page failed:** Cloud Logging, function `watchSite` — `[siteWatch] NOT LOADING:` names each. If no notice comes,
  the same two checks as the Error Log's (OPERATIONS_REFERENCE.md). The rules: `functions/site-watch.js`.

## The Pages mirror — closed, and what it still serves

**Closed after Thursday 17 December 2026** (owner). `mirror-gate.js`, first in the head of every app page and guide,
sends every device at `https://garethdavidmiller.github.io/roster-app/` to `moved.html` (“We’ve moved”), whose button
opens the same page at `myb-roster.web.app`, with the steps for that device. The rules: `mirror-gate.js`'s header.

**No notifications** (owner, 19 Dec 2026): a device subscribed there is unsubscribed by the mirror's own service worker
at its next update. `.claude/rules/notifications.md` → "The Pages mirror takes no notifications".

**What it still serves:**

- **The Pay Calculator's one way through.** A browser holding Pay figures at the mirror is told so on `moved.html` and
  offered `paycalc.html?keep=pay` there, to save a backup (💾 Move Your Pay Data): storage belongs to an address, so
  those figures would otherwise be stranded.
- **Who still comes in this way** (owner, 23 Dec 2026). The page's button adds `from=old` (`from=old-pay` while no copy
  of the figures is known to be saved), and the Calendar's install notice then opens again, naming what is left behind
  (`old-address.js`).
- **Every committed file, `docs/` included** — which nothing in the app reads.

**How it is published.** `deploy-mirror.yml` publishes only the commit a SUCCESSFUL "Deploy Firebase Hosting" run
released, proves the live mirror serves that version, and reports a failure on the `deploy-failure` issue. It stands
down if Pages is switched back to building from the branch, which is what the root `.nojekyll` is for. By hand: Actions
→ "Deploy GitHub Pages mirror" → Run workflow, from `main`.

**Turning Pages off — on 1 January 2027.** The address closes on Thursday 31 December 2026 (owner, 26 Dec 2026), and
`moved.html` says so. In one change, in this order:

1. **Turn off Pages** (Settings → Pages) and delete `.github/workflows/deploy-mirror.yml` and `.nojekyll` in the same
   change (the workflow fails, by design, when it cannot read the Pages setting).
2. **Remove the address** from the API-key referrer allowlist (`garethdavidmiller.github.io/*`) and from
   `ADMIN_FUNCTION_ORIGINS` (`functions/index.js`). The CSP does not name it. **Leave `myb-roster.firebaseapp.com` in
   the CSP**: the New CEA Link PDFs are read from there.
3. **Delete what only the mirror used**: `mirror-gate.js` and its tag on every page and guide, `moved.html`,
   `mirror-moved.css`, `mirror-move-words.js`, `retireMirrorPush` (`service-worker.js`); and who came in that way —
   `old-address.js` and its callers, `OLD_PAY_SAVED`, and the install notice's words for them (`old`, `install-notice.js`).
4. **Take the old address out of the checks that read it**, or they report an outage: `production-currency.yml` (every
   hour), `e2e/live.spec.js` (which `live-health.yml` runs) and the warning at the end of `deploy-hosting.yml`'s live check.

**Silent if forgotten:** Pay Calculator figures still at the mirror go with it, so remind anyone who has some first.

## The staff PIN (retired)

**Retired 23 Nov 2026 (owner)**; everything is done (DECISIONS.md → "The staff PIN retired"; the manual steps:
`git show 7823f9953:docs/archive/OPERATIONS_REFERENCE.md`). **Keep** `roles/iam.serviceAccountTokenCreator` on the runtime
service account: `getDocumentUrl` needs it. Turning off Anonymous sign-in is the one optional step left:
KNOWN_LIMITATIONS.md → "The member claim". **Never write the PIN's value anywhere** — not in a doc, a commit, a ticket or
a test.

---

## "The app looks different" — the new design

The design (Satin) is on **every device** and cannot be turned off (owner, 13 December 2026). Nothing anybody has recorded
changed with it. The previous design is kept at the tag `legacy-design-final`; what bringing it back would take is in
`docs/archive/README.md`.
