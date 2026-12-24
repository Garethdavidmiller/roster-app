# KNOWN_LIMITATIONS.md — Intentional constraints and deferred work

*Last updated: December 2026 — v30.80 · Updated every 0.10 version*

These are documented decisions, not oversights. Read before filing a bug or suggesting a fix.

**Every entry says four things:** what goes wrong · who notices (or that nobody would) · the workaround · the planned
fix, or the decision not to fix and whose it was. The reasoning a module header already holds is pointed at, not copied.

Every heading here should read as **still true today** (`doc-parity.test.mjs` fails one that reads as closed). When an
item closes, delete it — git keeps it, and this file's longer accounts as of 1 Dec 2026 are
`git show 7823f9953:docs/archive/KNOWN_LIMITATIONS.md` — and keep any durable lesson in the module header or contract
that owns it, and any decision in `DECISIONS.md`.

---

## The repository's history is large, and stays so (owner)

`.git` is about 1.4 GB (3 Nov 2026) from committed copies of the Links 26 pack zip and `docs/links-24`. The zip is now
built on demand and untracked (`docs/links-26/tooling/pack.py`); rewriting history was ruled out.

## A searchable dropdown shows fewer matches above a phone keyboard — an owner decision (29 Nov 2026)

A list with a search box is a fixed 85svh bottom sheet (`.lb-sheet.picker-sheet-overlay--search`,
`shared-overlays.css`), so with the keyboard up about one or two matches show while typing (measured with an assumed
keyboard height, not seen on a phone). The option, not taken without the owner: grow the sheet to nearly full height
while the box has focus on a phone.

## The Pages mirror turns devices away by a script, not a wall

`mirror-gate.js` sends every device at the mirror to “We’ve moved” (OPERATIONS_REFERENCE.md → "The Pages mirror —
closed"). It is a courtesy, not access control — nothing at the mirror is secret that the main address protects. **What
still opens the app there:** a browser with scripts off (which cannot run the app either); and, by design, the Pay
Calculator through `?keep=pay` for a browser holding figures there. **What would end it:** turning Pages off.

## Operations reads both reports on every visit, folded or not

Usage and App Speed (`operations-usage.js`, `operations-speed.js`) are read when Operations opens, whichever card the
admin came for: five Firestore documents and the `getSignInStats` call, one of them the month's speed record, the
largest the page reads. That is also what fills their folded rows' chips, so reading each on first open would lose them.
**What would close it:** a small summary document written beside the speed record. **Not pursued (18 Dec 2026):** the
page is the admin's alone and opened now and then, and that is a new write path, a rules change and a backend-first
release.

## The deploy gate can flake, and a failed deploy does not retry itself

`deploy-hosting.yml`'s `check` job runs the same `npm run check` as the pull request, and has failed it once while the
pull request passed. Staff stay on the previous release meanwhile.

- **Who notices:** the `deploy-failure` issue (`.github/actions/report-deploy-failure`). It covers setup failures and
  timeouts too (`workflow-hygiene.test.mjs`); an outage that takes down `checkout` or the action takes it with it.
- **Workaround:** **pull the log promptly** — the one chance to name the test — then run the workflow on `main` (Actions
  → Run workflow). Do the same when a documentation-only commit (`paths-ignore`) would otherwise leave production stale;
  a re-run of an old run stops itself once a newer one exists.
- **Decision:** `npm run check` stays single-shot — a retry would hide a flake and give an intermittent product bug a
  second chance to reach staff. Playwright retries once in CI and reports it as `flaky`.

### The `webkit` job is intermittently red, and only a few of its tests gate a release

The iPhone's Safari jobs (`webkit (mobile-safari…)`) run in branch CI (`e2e.yml`); desktop Safari runs only nightly on
`main` (`webkit-nightly.yml`), except for a browser test the pull request changed (`webkit-changed`). Neither is in
`deploy-hosting.yml`: a WebKit-only flake would keep staff on a stale version. The deploy's `safari` job runs a few
instead (DECISIONS.md → "A few Safari tests gate the release"). Merging with `webkit` red and the rest green is designed
behaviour unless the merge ruleset requires it (OPERATIONS_REFERENCE.md → "Merging to main", step 1).

- **How to read red:** one retry covers the measured flake (`playwright.webkit.mjs`); an engine difference fails both
  attempts, so **a red `webkit` means something**. Different failing names between runs ⇒ flake; the same test failing
  again ⇒ investigate. `e2e/flaky-reporter.mjs` names each pass on retry.
- **A pass on retry can still be a real bug.** Before calling a test a flake, give it one run that logs.

## Two editors on one day: warned whenever the server can be asked

Every manual record has one fixed id per member and date (`manualOverrideId`, `override-id.js`). Every Admin save of a day
reads each day it writes in the same transaction (`commitChecked`, `admin-override-store.js`) and refuses the whole save,
naming the days, unless each still holds what the page showed; a delete compares every field and the revision
(`sameOverrideRecord`, `override-compare.js`). Each check first waits for this device's own unsent saves
(`whenOwnWritesSentFor`). The weekly import (`saveRosterWrites`, `roster-import-save.js`) checks every record it DELETES
the same way; a part that only adds is a plain batch. A manual record always outranks an import, so only a deletion can
lose a colleague's edit.

**What still goes wrong — each deliberate, each to revisit if a lost edit is reported from it.** Nobody is told in the
cases where the later save simply stands.

- **Offline, the later save still wins.** A save made offline, whose check could not reach the server (Firestore tries for
  about eight seconds), or whose own earlier saves have not gone within eight seconds, is held as a batch and sent
  unchecked. A save that REMOVES a day is never held: offline it is refused, writing nothing.
- **A colleague who made exactly the same change is still a colleague** — their name is on the record, so the save is
  refused rather than counted as done.
- **A long range booking** (only a long absence needs more than one commit, about 450 writes each) checks part by part; a
  later part refused after earlier ones landed stops there, says some days are saved and refreshes the list. It compares
  with what the page held when the booking started.
- **The week grid does not see an import that arrives after its row was drawn**: an import record has its own id, so a
  change staged on that day is saved over it without a warning — except a rest day whose rest-day warning was accepted
  first, which `planAlWeekSave` (`admin-al-week-save.js`) names.
- **Two imports of the same week at the same time** do not see each other (import records take random ids). Only the
  admin imports, so it is two tabs of one person.
- **Duplicates from before the fixed ids** clear only when that day is next saved or deleted from Admin; an import is never
  treated as a duplicate. On the capped All-staff list an old day may not be loaded, so select the member first. None has
  been counted. The cache keeps a manual change over an import, and otherwise the newest (`shouldReplaceOverride`,
  `override-utils.js`); an import duplicate is cleaned up in the Firebase console.

## Admin's Save may miss the first tap after typing a time — seen only under iPhone emulation

In Playwright's iPhone emulation (WebKit, touch; 16 Dec 2026), a tap on Save while a Change a Shift time box still has focus
never reaches the button: no message, no write. A second tap, or leaving the box first, works. Desktop Safari and both Chrome
projects are unaffected. **Not yet seen on a real iPhone** — the owner to try: type a row's times, then tap Save with the
keyboard still up. `e2e/admin-week-grid.spec.js` ("a 13-hour shift…") leaves the box first, and says why. If a real phone
shows it, the fix belongs in the time boxes' `focusout` handling (`admin-time-inputs.js`), with a WebKit test that taps
straight from a box.

## Admin saves are slow on iPhones — one cause found, others still being measured

**What goes wrong.** An Admin save sits on "Saving…" past the 8-second notice with full signal, then arrives (reported Oct
2026 on iPhones, once on Android). The time is spent waiting for Firestore's server; the notice names the signal only when
the browser reports being offline.

**The cause found: another account's unsent write.** A checked save first waits up to `OWN_WRITES_WAIT_MS` for this device's
earlier saves, and that wait never ends while ANOTHER account's unsent write is in Firestore's on-device queue: the SDK's
lookup is not bounded to the signed-in account (`@firebase/firestore` 4.19–4.20; signed-in journey 19).

**What the app does** (reasoning: the headers of `claim-retry.js`, `own-writes.js` and `firebase-client.js`): **online, every
phone asks the save's own records FIRST** (`ownWritesSentFor`, owner's choice, 27 Nov 2026) — clear, the save goes straight
on; a record still queued, or one the cache cannot answer, waits as before. Offline the wait comes first, and when it runs
out the records are asked. Admin's saves and the roster import use it. **The price:** this account's own unsent write to a
record the save does NOT touch is not waited for; a phone with full bars and no data spends about sixteen seconds before a
save is held.

**Who notices:** the Error Log's "Slow save (diagnostic)" entries — the save's time, the time **in the background**, a
**sign-in token** time and the own-saves wait (`trackOwnWritesWaits`, `slow-save.js`). Read them in that order: background
first (iOS freezes a backgrounded app and the clock runs on), then a token taking seconds means auth, then a long wait points
at the connection. They are not counted as unresolved errors (`DIAGNOSTIC_PREFIX`; OPERATIONS_REFERENCE.md → "The Error Log
notification").

**Still open:**

- **The fault is Firebase's**, and gone from 4.21.0's code (loaded since v30.14; unproved on a phone). Clearing the leftover
  from the SDK's storage was offered and not chosen (owner, 24 Nov 2026): it edits private storage, and the public
  clear-the-cache would discard the member's own unsent saves.
- **Whether anything else is slow is unmeasured.** Read the iPhone entries before choosing another fix.

## The iPhone status bar is solid — and was changed without a device to test on

Every page sets `apple-mobile-web-app-status-bar-style` to `black` (`page-contract-parity.test.mjs`): under
`black-translucent` the header's logo and title drew blurred under iOS's status bar in the installed app (iPhone 18 Pro).
**Unconfirmed:** whether an EXISTING home-screen install picks the change up without being re-added, and how the solid bar
looks against the navy. **Fallback if the blur persists on a fresh install:** keep `black-translucent` and push the header
down instead — a guess at the band's depth.

## iPhones keep two separate copies of what the app stores, and Safari clears one of them

Two iOS behaviours, reported rather than documented by Apple (WebKit bug 181849; WebKit's tracking prevention). Android
shares storage between browser and installed app, so neither applies there.

- **The Home Screen app does not share Safari's storage.** Installed from Safari, it starts with no sign-in, no Pay
  Calculator figures, no notice flags and an empty App Notices list.
- **A Safari tab loses everything after seven days of Safari use without a visit** — localStorage, IndexedDB, the service
  worker and its caches. The Home Screen app's count moves only on days it opens.

**What it costs, worst first:** Pay Calculator figures (the one thing that cannot be recreated — they live only in
localStorage, by design); the sign-in; notice flags (a notice can come round again); and the Usage counts, which see a tab and
an install as two devices.

**Workaround:** the install wording on the Calendar and in Settings tells an iPhone member to copy their figures first with 💾
Move Your Pay Data and that they will sign in again; the Pay page says figures are kept in this browser; an emptied calculator
points at Restore; on an iPhone the backup goes through the share sheet. **What cannot be done:** move the figures
automatically, or protect a tab-only member who stays away a week. Whether Safari grants `navigator.storage.persist()`
(`requestPersistentStorage`, `ls.js`) and whether that exempts a tab is unknown — `PHONE_RELEASE_CHECKLIST.md` has the device
check.

## Development-tool advisories that only a downgrade would clear

The ROOT tree is development tooling only (the Firebase CLI, the rules harness, Playwright, ESLint); nothing in it is served.
**Do not trust a count written here; run `npm audit`.**

- **Inside `firebase-tools` and ESLint's own packages**: npm offers only `npm audit fix --force`, which DOWNGRADES a major
  version — declined. They clear as the tools update; re-run `npm audit` after each bump.
- **`firebase-tools` 16 needs Java 25**: its emulators refuse anything older, so every `setup-java` step in the workflows pins
  25 and a local run needs it too. The `sun.misc.Unsafe` deprecation warning as they start is harmless.
- **One `overrides` entry is deliberate:** `@napi-rs/canvas` is pinned to `1.2.1`, as `functions/package.json` does, so an
  install cannot take a release under two weeks old.
- **If `npm run test:rules` ever fails to CONNECT after a dependency change, look at the `@grpc/grpc-js` version Firestore
  resolves to first.** `.github/dependabot.yml` says which dependencies the update bot leaves alone, and why.

## The test matrix and the phones staff carry

Both WebKit lanes run at the iPhone Pro geometry staff carry (`IPHONE_PRO_VIEWPORT`, `playwright.webkit.mjs`) under the iPhone
13 descriptor. Left out on purpose:

- **The 17 Pro descriptor** — it would change only the user agent's iOS number, which the app never reads.
- **Landscape (874×402, 956×440).** Playwright's Linux WebKit reports every safe-area inset as zero, so a baseline would prove
  nothing about the Dynamic Island. A real iPhone in landscape is a device check.

### The Playwright upgrade — the baselines come from CI's render, not the container's

- **A container's render differs from CI's, even on the same browser build** (it breaks some lines of Inter differently).
  **When the lane on a pull request disagrees with a baseline drawn here, believe the lane**, and take the actuals from that
  pull request's `visual-diffs` artifact (check its digest; `scripts/refresh-visual-baselines.mjs`). It is why the update bot
  leaves `@playwright/test` alone.
- **The repository's Playwright can be ahead of the dev container's browsers.** **Workaround:** launch Chromium with
  `executablePath: '/opt/pw-browsers/chromium'` from a scratch config that imports the project's, with `testDir` and the web
  server's `cwd` absolute; WebKit takes `npx playwright install webkit`.

### Every browser job is pinned to Ubuntu 24.04

Every job that starts a browser says `runs-on: ubuntu-24.04`, not `ubuntu-latest` (now 26.04), because the baselines are CI's
render on 24.04 (the list and reason: `e2e.yml`'s smoke job).

- **Deferred: move them all together**, as their own change, with every baseline redrawn from CI's render on the new image. One
  job left behind would test a browser the others do not.
- **Deferred: `install-browser-deps` reports success when Playwright declines to install.** Its fallback exits 0 on an
  unsupported image, so the failure surfaces at browser launch, hundreds of tests later. A launch check would name it at the
  step; `workflow-hygiene.test.mjs` pins the fallback's shape, so the test changes with it.

### Playwright's WebKit crashed on a navigation after a Back — whether Safari on a phone does is unchecked

Playwright 1.56's WebKit crashed on leaving the page after two `history.pushState` calls and a `history.back()` — the shape of
any exit from a dialog opened over the drawer. The repository's Playwright no longer does. **Open question:** Safari on a phone
is not believed to share it, but nobody has checked. To check: Admin → change a row → ☰ → Calendar → **Leave**.

The Leave test (`e2e/admin-unsaved-work.spec.js`) stops the navigation with a `204` and asserts the request. **Never skip such a
test on WebKit**: it is the lane's only view of the dialog, the drawer and the guard on Safari's engine.

## Security

> **Forward plan:** `SECURITY_RELEASE_PLAN.md` — the work still open and the ordering that keeps a fix from causing an outage.
> **Still deferred:** App Check (Track D, below) · password retirement (Track C5, gated on ≥90% migrated **and** Track E —
> `MAINTENANCE_CALENDAR.md` → Trigger points).

### The document FILES are protected by a bearer URL, not by auth

The deployed exception and what closes it are `ARCHITECTURE.md` → EXC-007. While it is open:

- **The signed URL depends on one IAM grant** (`roles/iam.serviceAccountTokenCreator` on the runtime service account, on itself —
  RECOVERY_RUNBOOK.md → 5b). Without it every call answers 503 and nobody notices, because every open falls back. **Check:** open
  a document and look for `storage.googleapis.com`, not `firebasestorage`, in the address.
- **A stored link can go dead** (a document saved more than a day after its file can miss a key a run removed), and a re-sent
  upload arriving after another for the same date leaves the document naming a deleted file. Members still open through the signed
  link; Document links → Check counts both and Replace mends them (`functions/doc-link-rotation.js`).
- **Document retention bounds the exposure, but is not a guarantee.** Huddles go at 3 months (`pruneOldHuddles`,
  `functions/huddle-retention.js`), Circulars and Newsletters at 6 (`pruneOldDocs`, `doc-retention.js`), and deleting the object
  kills its URL. **Neither is scheduled** — each runs after an upload of its kind, so if uploads stop nothing prunes, and the
  browser sweep refuses to run without server time. A partial failure orphans the Storage object (Firestore is deleted first, so
  nobody sees it, and it still serves its URL); the Huddle sweep retries once (`sweepHuddleOrphans`), the other sweep has no such
  step, and only a Document links run switches an orphan's link off. **Planned home:** a scheduled Function.

### Real payslip figures stay in git HISTORY (owner decision, recorded not accepted)

The pay-maths fixture — thirteen of one colleague's real payslips — is the gitignored
`test-fixtures/payslip-actuals.local.js` (`sw-asset-check.test.mjs` guards the ignore rule), so nothing serves it. **It is still
in every commit up to v23.71, and in the SERVED `roster-data.js` before v14.68**: anyone who clones the public repository can read
it.

- **Decision:** scrubbing declined on cost (owner) — a `filter-repo` rewrite changes every SHA on `main`, breaks clones and every
  commit link in these documents, and cannot recall bytes already served.
- **What would close it:** making the repository private, which also ends the Pages mirror and so waits for Pages to be turned off
  (OPERATIONS_REFERENCE.md → "The Pages mirror — closed").

### No restore has ever been TESTED — and the portable export is still not set up

PITR and a managed backup schedule are on (confirmed against the live project, 19 Sep 2026). **A backup nobody has restored from
is a belief, not a capability**, and nobody would notice until the day it is needed.

- **The restore path is written down and unexercised.** A restore lands in a NEW database (`(default)` cannot be overwritten), so
  the sequence is restore → verify → cut over. **Procedure:** `RECOVERY_RUNBOOK.md` → "6. The RESTORE DRILL".
- **The portable GCS export (the runbook's section 3) is not set up.** PITR and managed backups live in the same project; an export
  to Cloud Storage is the copy that survives losing it.
- **The owner asked for the steps on 23 Dec 2026** and will do the practice when it suits: the row is in `MAINTENANCE_CALENDAR.md`.
  Until then, do not describe the backups as tested.

### Named colleagues' leave figures remain in git history, and no guard classifies `docs/`

The workbook's per-person reconciliation log is the gitignored `docs/AL_WORKBOOK.local.md`; the committed `docs/AL_WORKBOOK.md`
keeps the method, with worked examples reading *"a member"*, plus a name-spelling map with no figures (public by
`AUTH_AND_SESSIONS.md` → "Public by decision").

- **The log is still in git HISTORY**, as the payslip fixture is; rewriting history is the owner's call and has not been taken.
- **A fresh checkout does not carry the log**, so a new session starts without the reconciliation history — accepted, reversible by
  un-ignoring the file.
- **The public classification was reasoned about SHIFT PATTERNS** (on the station's printed rosters). A leave balance is not
  printed, and is a different class of third-party personal data.
- **No guard CLASSIFIES what `docs/` publishes.** `public-data-classification.test.mjs` covers the world-readable roster files only.
  `payroll-anonymity.test.mjs` scans every tracked file for a roster name beside a payroll term, a leave balance, or a leave figure
  or tally within three lines; a new personal field that names nobody, or a name beside a word neither vocabulary lists, passes.
- **The leave uploader's file has four locks**: `scripts/make-leave-file.mjs` will not write inside a checkout, `.gitignore`
  excludes it under every name a copy gets, the commit hook refuses one by content, and `leave-file-privacy.test.mjs` fails in CI on
  a tracked one (format marker and seal). The same days copied into a doc without the seal pass both guards.

### A row comment that said too much about a colleague remains in git HISTORY

Until 10 November 2026 a comment over one row of the world-readable member table said more about that colleague than their roster
move. No file carries it now; **git history keeps it, and so does one commit's SUBJECT line** — rewriting either is the owner's
call. The guards read only the member table (`roster-data.test.mjs`, `public-data-classification.test.mjs`);
`payroll-anonymity.test.mjs` matches a name and a payroll term on ONE line (leave figures within three).

### Admin/manager password is surname-derived (F-SEC-1) — the owner chose leave-as-is

Every account's default password is the member's surname (`surnamePassword`), so an **admin** or **manager** account still on its
default is guessable by anyone who knows the URL and the convention (the login hint states it).

- **Who notices:** nobody — a guessed sign-in looks like a real one.
- **Fix, one action away:** each account sets its own password in Settings → Password, after which the surname no longer works. The
  master admin account has its own (owner-reported, 25 Jul 2026). The **management accounts**, which write any member's leave,
  absence and shifts on behalf, are what stays open; Operations → Account status shows who has migrated — check there, not here.
- **Decision: leave-as-is** (owner, July 2026). A targeted fix (a real secret for those accounts, with a `setupRosterAuth` guard) was
  scoped and not built: impact-high, likelihood-bounded by an unadvertised URL and a small known team. The staff-wide replacement is
  Track C (SECURITY_RELEASE_PLAN.md); the surname is not retired until C5.
- **Revisit when** the URL is advertised more widely or the app becomes official Chiltern infrastructure: confirm the admin and
  manager accounts have their own passwords first. Do not treat the guessable password as fixed until they have.

### CSP connect-src uses the `https://*.googleapis.com` wildcard — narrowing was tried and reverted

Narrowing it to `firestore` / `identitytoolkit` / `securetoken` / `firebasestorage` broke the deployed-CSP CI proof
(`e2e/csp.spec.js`, the `csp` job): on a real network the SDK reaches more `*.googleapis.com` hosts. The local `npm run test:csp` was
a false pass, because behind the dev container's proxy the SDK never reached them.

- **Decision: the wildcard stays.** It admits only Google-owned origins, `script-src 'self'` already blocks injected script, and
  there is no live vector.
- **If narrowing is retried:** capture the COMPLETE host set from a real-network run (every `blockedURI` in the CI `csp` job), list
  exactly those in `firebase.json` and every page's `<meta>` (`npm run generate:copies`), and confirm the CI `csp` job, not just a
  local run, goes green.

### GitHub Pages mirror — CSP via `<meta>`, with two residual header-only gaps

GitHub Pages serves no custom headers, so every page carries a `<meta>` CSP mirroring `firebase.json`'s (`npm run generate:copies`
writes them; `e2e/csp.spec.js` proves them), and a `<meta name="robots">` for `X-Robots-Tag` (a `robots.txt` cannot work under
`/roster-app/`). A new page needs both metas; the guards say which is missing. **Residual gaps on the mirror only — accepted, and gone
when Pages is turned off:**

1. **`frame-ancestors 'none'` cannot be expressed in a `<meta>`**, and Pages sends no `X-Frame-Options`, so the mirror can be framed.
   Storage partitioning bounds it: a third-party frame gets empty storage, so the framed app is signed out.
2. **`Cache-Control: no-cache` is not applied** (Pages sends `max-age=600`); the service worker never rewrites a cached file and
   fetches a miss `no-cache` (`service-worker.js`).

### localStorage session can be forged for UI access (#14)

The `myb_admin_session` key can be edited in DevTools to show another member's or the admin's UI. It creates no Firebase identity:
write pages need the member's OWN named session, and `overrides` writes require the BOUND name (`memberName()`; "The member claim",
below) or `admin`/`manager`. **Never quote the raw `token.name ==` form:** copied into a new rule it reopens the self-set display-name
hole. Local UI checks are not security controls. Practical risk is low for a small known team. Status of record: AUTH_AND_SESSIONS.md →
"Write isolation (B0–B3)".

### A signed-in session lasts 60 days regardless of use — renewed on each open in the installed app (owner decisions — accepted trade)

`SESSION_MS` in `session.js` is set at sign-in and is the only clock (owner decisions). In the app installed on a phone it is renewed
on each open (owner, 26 Nov 2026 — `renewInstalledSession`; AUTH_AND_SESSIONS.md 2); a browser tab or desktop keeps the fixed 60 days.
**Do not restore an inactivity cutoff** on the assumption it was load-bearing. `session.test.mjs` pins the properties; `createdAt` is
no second clock, only compared with the member's last reset (`sessionPredatesReset`).

- **Never count active people from `lastSignInTime`**: a long session hides a daily user (`getSignInStats` reads `lastRefreshTime`).
- **Who notices:** a LEAVER whose device holds a session keeps the signed-in *UI* for up to 60 days — in the installed app, 60 days
  from the last renewal, which stops within the hour of their account being disabled. **The real control** is Operations → Staff Login
  Accounts → tick "Disable accounts for anyone no longer on the roster (leavers)" → Set up accounts: the ID token stops refreshing (≤1
  hour), every read and write to the server fails, and Admin blocks a name that is no longer on the roster. **That is true only online.**
  With no connection Firebase restores the stored user unchecked, so a disabled leaver's phone can still show the roster it had already
  saved (measured on SDK 12.16.0, August 2026). Sign-out, a disabled account, revoked credentials and the `CLAIM_EPOCH` sweep all revoke at once, so the timer's length is a UX choice, not a security one.

**One interaction to expect on iOS.** `decideAccess` grants `named` only when a live local session is backed by a **restored Firebase
identity** (`calendar-access-core.js`). A device holding the session without the identity shows the member sign-in card ("This device
needs to sign you in again…"); a silent re-sign-in is tried first and one tap on "Sign in" recovers it. Expect support questions, mostly
from iPhones, rather than diagnose it. **The cause is NOT Safari's seven-day rule** (that deletes all storage together, so its victim
arrives signed out); the likelier route is an IndexedDB read that fails in a hidden page — unconfirmed on a device.

### Task #1 — every domain the app is served from must be in the API-key referrer allowlist

The rule and its twin, `ADMIN_FUNCTION_ORIGINS`: `CLAUDE.md` → Project identity. **Who notices:** nobody on screen; `live-health.yml`
on its next run.

### Deep-review residuals (July 2026) — accepted / inherent, not code-fixable

- **A native `<select>` has no deterministic height until given one** (`line-height: normal` resolved to 17px or 20px on identical
  code). The native-by-decision ones (`select-sheet-parity.test.mjs`) carry no tight visual baseline, so the one-line fix is available
  and unused.
- **Analytics dynamic-map values can be forged.** `analytics/activeAccounts` and `analytics/perf_<month>` hold maps rules cannot
  iterate, so a signed-in member could write a plausible false count. The rules validate shape and block key removal, `pv_` counts are
  int-checked, and both cards read only a whole number under a million, anything else as zero (`storedCount`, `usage-stats.js`).
  Admin-only aggregates; App Check territory.
- **`passwordSetAt` vs `resetAt` is a two-system stamp, not atomic.** A sub-second interleave of a self-set and a reset can momentarily
  misreport the "migrated" chip; it self-heals. `resetAt` is also a CONTROL (AUTH_AND_SESSIONS.md 23; `signedInSinceLastReset`,
  `firestore.rules`), so every path that restores the surname default writes it FIRST and changes nothing if it cannot.
- **An open Huddle viewer can hold a superseded link.** Two Power Automate runs for one date send one push, which carries only
  `/#huddle`; only a viewer already open keeps the older link.
- **`style-src 'unsafe-inline'`** stays: the app sets inline styles from JS, and script is fully locked down. The
  `firebasestorage.googleapis.com` entry, redundant under the wildcard, is kept for readability.

### The App Speed record can fill in a month of many releases — shown, not prevented

Each month's speed counters are ONE Firestore document keyed partly by version, and a month can hold about a hundred versions.
Firestore refuses a document over 1 MiB or 20,000 fields, the app swallows the error (best-effort analytics), and the card would
silently stop changing for the month.

- **Who notices:** the card states how full the record is (`perfRecordFullness`) once it is half full, amber from three quarters. The
  counters must stay exempt from indexing (`firestore.indexes.json`), or the nearer 40,000-index-entry ceiling returns.
- **Fix, not built:** shard by week, or fold old versions into one key. The kind-of-device slot is not spare to drop: the card reads it
  (DECISIONS.md → "The App Speed card answers live questions only"). Nothing yet says the limit is near.

### The Usage counts are a trend, and not comparable across v25.00 — accepted

What the figures count changed in October and November 2026, so a month before November 2026, read from the data, is not the same
measure: page views then included the app's own reload after an update (about one Calendar open in seven); "Last 30 days" now counts
each member-device on its LATEST active day (`rollingMove`, `usage-stats.js`), so the figures stepped up as devices updated — not
growth; and the Calendar now counts only once a signed-in member is granted access (`calendarAuthReady`).

**Inherent:** a moved count is a `+1` on today and a `-1` on the day it left, in one write; if the original `+1` was lost, the `-1`
lands on a day that never had it, so a negative day bucket in `activeAccounts` is that, not corruption (the card clamps sums at zero).
One person on two devices counts twice, and cleared browser data counts again; the card's ? panel says so.

### The App Speed card's "First appears" cannot mean the roster — inherent

First Contentful Paint is the first pixel of content, which on the Calendar is the **splash**. It is kept because it separates a slow
network from a slow app; read **Usable** (`markPageReady`, `perf-reporter.js`) for how fast the app is, and `domReady` is labelled "Code
loaded". **"Usable" is a smaller population:** an open that had to sign in first records none, so the smaller total is not fewer opens.

### "Left before usable" is a floor, and documents open in a new tab are not timed — inherent

- **A floor, not a count** (`leftBeforeReady`, `perf-reporter.js`). The write is sent the moment the page is hidden or unloads, but an
  unload can take it with it. An open that had asked for a sign-in, or loaded while nobody looked, is not counted.
- **The document's own page is not timed.** A Circular, a Newsletter and a file Huddle open in a new tab over the app; the app times
  (`docOpen` / `docFailed` / `docLeft`) until the reader has the Open button, never the file loading in that tab.

### A deliberate burst of reset requests can still show who asked recently — bounded, still open

`requestPasswordReset` answers a recorded request and a throttled repeat with the same body, neither before
`RESET_REQUEST_ANSWER_FLOOR_MS` (3 s; not lower — the claim's capped retries need it). A large DELIBERATE burst can still hold a
recorded request on Firestore's locks past the floor while a throttled one meets it. **Bounded:** every name probed is recorded as a
request the admin sees, and each name can be probed once in ten minutes. **Fix, deferred:** send the push from a Firestore trigger so no
answer waits on it — a new deployed function, for a release that needs one. App Check would also blunt it.

### Settings outside the code that nobody has checked from here

**Email enumeration protection:** with it off, Firebase's sign-in API can say which roster addresses have accounts. The addresses are
derivable from the public roster, so it tells an outsider little. **Check:** Firebase console → Authentication → Settings.

### A lost-phone reset still leaves one narrow gap: the surname

Operations → Reset with "Their phone is lost or stolen" ticked sends no notice and deletes every push record the account owns, and the
rules refuse a push record from a sign-in older than the last `resetAt` (`signedInSinceLastReset`). **The gap:** a reset puts the
password back to the surname default, which the sign-in card's hint names, so for a member who had their own password the finder gains a
door until the member signs in elsewhere and chooses a new one (the outcome asks the admin to arrange exactly that). Closing it fully
needs a "sign out everywhere, keep the password" endpoint — **declined (owner, 13 Nov 2026)**: DECISIONS.md → "No 'sign out everywhere,
keep the password' action".

### Firebase App Check — declined as an immediate action, RETAINED as Track D

> **`SECURITY_RELEASE_PLAN.md` → Track D is authoritative for whether and when**: sequenced last, **monitor-first**.

App Check (only our own pages may reach Firestore/Storage) is a real code change that shares task #1's silent failure mode (miss a
served domain and writes fail), gates which clients connect rather than what a signed-in client may read, and pays little for this
threat model. **Revisit when** the app is advertised more widely or becomes official Chiltern infrastructure.

---

## Pay calculator

### 2027/28: two figures are last year's until they are published

2027/28 is in the calculator (owner, 23 Dec 2026), its payslips paid 9 April 2027 to 10 March 2028. Two of its figures are not out, and
nobody at Marylebone uses either (owner, the same day): each is 2026/27's, marked `standsIn` in `paycalc-calc.js`, and the payslip's own
row says so. `MAINTENANCE_CALENDAR.md` carries the swap.

| 2027/28 | Figure | Read from (23 Dec 2026) |
|---|---|---|
| Income Tax (England) | unchanged: £12,570, 20% to £37,700 of taxable pay, 40% to £125,140, 45% above | GOV.UK, Budget 2026 → Annex A (5 Nov 2026) |
| National Insurance | unchanged: £242 and £967 a week, 8% then 2% | the same page |
| Student Loan Plan 1 | £28,005 | GOV.UK, "Student Loans Interest Rates and Repayment Threshold Announcement" (10 Aug 2026) |
| Plan 2 · Plan 5 · Postgraduate | £29,385 · £26,025 · £21,000 | GOV.UK, "Student Loans Repayment Threshold Announcement" (12 Nov 2026) |
| **Plan 4 (Scotland)** | **not published**: 2026/27's £33,795 | GOV.UK's employer rates page for 2027 to 2028, when it appears |
| **Scottish Income Tax** | **proposed only** (3 Dec 2026), for a vote in February 2027: 2026/27's bands | gov.scot, read through a search only: read the page itself before using it |

**No 2027 pay rise is on record**, so the year prices at the rate paid now and the Settings card says so. The grid ends on 10 Mar 2028.

### Not a payslip replacement

The calculator estimates take-home pay from what staff enter. Real payslips can differ through arrears, adjustments and deductions it
does not capture.

### Pre-fill reads base roster + Firestore overrides only

"Fill from calendar" counts special-rate shifts (Sat/Sun/BH/RDW/Boxing Day) only; contracted weekday hours are paid as basic pay
automatically and have no box. A payslip with no special-rate hours is marked by the "No special-rate hours on this payslip" tick (or
"Fill these from your calendar" on a payslip whose changes loaded and show none) and then counts as entered (`noSpecialHours`,
`paycalc-format.js`). The suggestion is advisory: staff check it against their payslip.

### A backup made under a member's old name does not restore under the new one

A backup is filed under the name it was made with, so after a rename it is refused and the member is told to contact the admin
(`NOT_ON_ROSTER`, `paycalc-transfer.js`). **Workaround:** OPERATIONS_REFERENCE → "Changing a member's roster name". **Decision:** a
former-name record is not built (owner, 10 Nov 2026: renames are rare).

### A back-pay lump on an un-entered payslip is left out of "This tax year so far"

The year summary skips a paid payslip with no saved hours (listed under "Not entered yet"), lump and all, while the result card shows the
lump. **Judged correct:** counting only the lump of an unfilled payslip would make "N of M entered" and the money disagree. The HPP lump
behaves the same (`paycalc-year-summary.test.mjs`).

### From April 2027: the payslip the app suggests for a lump sum is saved as if chosen

While a year's pay rise is undecided, the first change on the back-pay card also saves the suggested "paid in" payslip
(`paycalc-backpay.js`, the save of `backPayPeriod`). Months later the card can say the lump "was taxed" on a payslip nobody confirmed. It
cannot happen before 2027/28 begins. **Fix by then:** save the payslip only when the member has changed the selector.

## Calendar / roster

### Text enlarged past 1.3× on a WIDE screen crowds the shift times

On a screen 1024px or wider — an Android tablet with its text size turned up, not page zoom — the times in a Calendar or Links Selector
day touch the cell's edges at 1.3× and are cut at 1.5×: the cells keep a fixed shape (`shared-cards.css`). The day's panel still gives the
whole shift. **Left:** the cell sizes are the owner's, and phones are fine at 1.3×. At 1.5× on a phone, the Settings "Using surname" chip
covers part of "Password", and Team View cuts long names.

### Override cache is never cleared on member switch

`rosterOverridesCache` (`calendar-overrides.js`, keyed `"memberName|date"`) holds every member's overrides without a size limit and is not
cleared on a member switch — a switch fetches nothing, since reads are by DATE for every member and `fetchedMonths` is keyed by month. It
grows with the months visited in a session: small in practice. Nobody notices; no fix planned.

### Deleting an AL doc destroys the swap evidence it carried

Leave written over a swapped-in day is the only record of the swap (`replacedType`). Cancelling that leave removes it, and the day reverts
to base REST; leave re-booked there is skipped by a range and warned about in the week grid, as any rest day is (`.claude/rules/admin.md` →
"AL on a rest day"). **Who notices:** the manager — the calendar now shows Rest on a day the member is contracted to work, and
re-recording the shift restores both display and evidence. **Decision:** not coded around; the shift's TIME was never kept, so it could not
be restored anyway. If it recurs without the re-record, store more than the type.

### What the Annual Leave sheet card does not put right (owner, Nov 2026)

What the card writes, asks and refuses is OPERATIONS_REFERENCE.md → "Checking the clerks' leave sheet"; every other difference is fixed by
hand in Admin. What it leaves open — the admin's own look at each person before confirming is the control in each:

- **The FIRST Save of a year cannot tell "cancelled since" from "never recorded"**: before any upload log for that year exists, leave
  cancelled after the clerks' last save reads as "not in the app". The per-person confirmation and the 14-day age limit stand in the way.
- **A Save the app could not read back, or whose record could not be written, is logged only by the next check of the same file, in the
  same visit.** Close the page first and it has no log: no Undo from the card (delete its days in Admin), and its days are unprotected
  until the next Save's log.
- **The Undo is for the latest Save of the year that changed leave or an allowance, once.** Earlier Saves are undone by hand; a rest day counted as swapped stays counted.
- **One spelling is one answer, in every grade block**: two people spelt alike in two blocks share one answer. It never files one's days
  under the other — the other's row stops the file, or the question returns with every copy.
- **It knows only what the workbook says.** Column E's undated days are reported as figures and never written; a column-E value with no
  comment has lost its dates for good (AL_WORKBOOK.md §8 defect 5).
- **The carry-over is matched by count, not by day** (earliest moved-back January days first), so a carry the app has not moved, or more
  moved days than carried, shows as a difference.
- **An old copy is compared, not saved**: past 14 days, with no save date, or a sheet for a year before last (the records of Saves that
  protect its first January are no longer kept).
- **An update waits** while an answer is on screen or answers wait unsaved; Clear lets it in. A notification tap waits only for an unsaved
  confirmation or an answer that writes, or a running Save/Undo.
- **The seal catches a hand edit, not a forgery** — the digest is public code. Using a file needs the admin's own sign-in.

---

## Navigation / accessibility

### No `inert` behind dialogs (focus is trapped; the background is not inert)

Every dialog traps Tab (the drawer, and every lightbox through `createLightbox`) and is `role="dialog" aria-modal="true"`, but a screen
reader's browse mode can still reach the page behind it. **Who notices:** TalkBack and VoiceOver users alike. **Deferred:** `inert` on
background content (used today only on in-page regions, never behind a dialog).

### The drawer does not pull back focus the iPhone keyboard's arrows move out of it

The ‹ › arrows above the iPhone keyboard move focus between text fields with no key event, so a Tab trap never sees them. Every
`createLightbox` dialog pulls such focus back (`_guardFocus`, `overlay-focus.js`); the drawer, its two lightboxes and the Huddle viewer
have their own traps and no guard, so the arrows can leave *Search the guides* for a field behind it. **Not built yet.** Device check:
`PHONE_RELEASE_CHECKLIST.md` → iPhone B.

### On an iPhone, reloading a guide opened at a heading goes back to that heading

On a RELOAD Safari scrolls to the `#heading` itself, where Chromium restores the reader's place. **Decision:** recorded, not built —
taking over `history.scrollRestoration` would fight Safari's reload on every guide for a rare gesture. The guide scripts themselves never
pull back a reader who has moved (`e2e/guides.spec.js` → "a deep link does not pull back a reader who has moved, or a reload").

---

## PWA / service worker

### PWA shortcuts — and the manifest `name` — require reinstall to update

Changes to `manifest.json` shortcuts, and to `name` (drawn by pre-Android-12 Chrome's splash), reach an existing install only when it is
removed and re-added (`.claude/rules/pwa.md` says why the name is short and ASCII).

### The first launch screen can show the old logo after an update

That screen is the phone's, drawn from its stored copy of the icon before any page loads; everything the app serves names only the new
icons (`icon-v2-*`). The browser refreshes its copy in its own time. **Workaround:** remove the app from the home screen and add it again.

### Printing from the installed app on iOS 27 does nothing — so the app says so

In a home-screen web app on iOS 27, `window.print()` does nothing — no sheet, no error, no `beforeprint` (WebKit bug 325259 places it in
Apple's web-app shell; no page-side workaround). **What the app does:** every print control goes through `print-guard.js`, which on an
installed iPhone or iPad explains and offers "Open in Safari". Every iOS home-screen launch gets it, older iOS included, because the user
agent's iOS version is frozen. **When Apple ships the fix** there is no version to raise: retire the guard once an installed iPhone is seen
to print. **Unconfirmed:** whether `window.open` from the home-screen app lands in Safari or its in-app sheet (both can print from the
share menu).

### Samsung Internet’s Dark mode repaints the app dark — the opt-out it ignores, and the per-device answer

On a Samsung phone the Calendar's cards and cells go dark grey, text light, hues kept and darkened. That is the browser's **forced-dark
algorithm**, not a theme in the app, which has none (`.claude/rules/css-tokens.md` → "No dark mode").

- **The app already opts out both ways** — `color-scheme: only light` on `html` (`shared-base.css`) and
  `<meta name="color-scheme" content="only light">` on every page (`page-contract-parity.test.mjs`). Chrome honours it; **Samsung Internet
  does not**, and Samsung says no page-side logic bypasses it. An install made from Samsung Internet is repainted the same way; one from
  Chrome is not.
- **What it costs:** the design only — every cell carries its word or emoji as well as its colour. A member may read it as a fault.
- **Workaround, per device:** turn Dark mode off in Samsung Internet (Settings → Appearance, or Labs — the menu moves), or use or install
  from Chrome.
- **Decision:** the only code answer is a real dark theme, which reverses the no-dark-mode decision on every page; declined (ROADMAP.md →
  "Dark mode (toggleable)" is where it would reopen). A darker palette or an inverted override would be repainted too.

### A second tab keeps no Firestore copy of its own — accepted (owner, 4 Dec 2026)

`persistentLocalCache()` (`firebase-client.js`) lets only ONE tab hold the IndexedDB cache. A second tab of the app in the same browser
falls back to a memory-only cache (the SDK logs "Falling back to memory cache"). Online, nothing differs. **Offline, in that second tab:**

- the member's own calendar still shows, from its stored copy (`calendar-own-copy.js`), with the "Saved copy" label;
- Team View, another member's calendar, the documents and anything else read from Firestore show only what that tab already read while it
  was open;
- a save made there waits in memory, so it is lost if the tab is closed before the connection returns.

**Why accepted:** it needs a desk PC, two tabs open, and a lost connection at once. The fix is `persistentMultipleTabManager()`, which
changes how every page's reads and queued saves behave, so it would need testing on each browser. Revisit if a member reports a save lost
this way.

### Service worker activates immediately (`skipWaiting`)

A new service worker takes over every open tab at once. In the rare mid-session race this causes, a hard reload resolves it.

### Mixed-version cache window during a deploy — mitigated, not fully closed (accepted)

Between a deploy and a client reloading onto it, a page could pair one version's HTML/JS with another's and throw. Mitigated: every asset
comes from the one version-pinned cache (`myb-roster-v{APP_VERSION}`); a miss that cannot be fetched falls back to the **newest** older
cache for HTML and JS alike (`matchNewestManagedCache`); and the `controllerchange` reload (`sw-register.js`) converges every client.
Roster data is always live.

**Residual (accepted):** a partially-warmed current cache can pair a fresh module with an older fallback for that one window, and a
`beforeReload`-deferred reload (an admin mid-edit) runs old JS against a new worker until it reloads. **Decision:** closing it needs
per-file version markers (every bump would touch many files) or per-load version coordination with a self-heal reload (a reload-loop
hazard), both in the highest-outage-risk file. Revisit only if a real mixed-version incident is seen.

### ⚠️ The installed PWA masks live-site breakage — verify the URLs, not your phone

An installed PWA launches, and updates, from its service-worker cache even when the **live deployment is completely broken** — a splash
that never clears, a `404`, a CSP violation, a missing API-key referrer entry. The June 2026 outage went unseen exactly this way.

- **Never treat "my phone works" as evidence the site is up.** Test the live URLs in a fresh private window — the checklist and cadence are
  **CLAUDE.md → "Deployment health check"** — after any change to `firebase.json` (CSP/headers), the Firebase SDK version, the API-key
  allowlist or the hosting setup.
- **Who else notices:** `live-health.yml` (`npm run test:live` on a GitHub runner, both origins, a DIRECT connection; a page still failing
  a minute later is reported on the `deploy-failure` issue), and `production-currency.yml` for the served VERSION, which reads a stuck
  splash as current. Neither replaces the manual check.
- **One red line is the policy working:** a refused `www.google.com/images/cleardot.gif` after leaving a page with an open Firestore
  connection (`e2e/csp.spec.js` names it).
- **A deploy-ignore pattern must never match a file the app imports at runtime.** That outage was a `**/*.mjs` in `firebase.json`'s hosting
  `ignore` dropping `purify.es.mjs`. No test guards this direction: when adding a runtime asset with a test-like extension, check every
  `ignore` glob.

---

## Roster data

### The base-roster drift detector is BLIND on a flat pattern — measured 60% coverage

`detectShiftedRow` (`roster-alignment.js`) needs a ±1 alignment to beat 0 by ≥3 matches against the base pattern — evidence that exists
only where a week has SHAPE. On a flat line a one-day slip moves two cells, never three, so it reports nothing: the people hardest to check
by eye are the ones it cannot speak for.

- **What still covers them:** the PDF's own grid — where it places everyone, each day is read from its own cell once the header is read
  Sunday to Saturday (`readGridPage`, `functions/roster-geometry.js`); on the AI's read of the PDF the geometry witness still refuses a
  claim in an empty cell. When `geometry.status` is `unavailable` these members have no independent check, and the review says so
  (`geometryCopy`).
- **Decision:** recorded, not fixed — a fix needs a second pattern-independent witness or a weaker threshold, and the latter would trade
  silence for false refusals on the rotating links. Revisit if a flat-line member is ever the one a misread week lands on.

### On an AI read, a rest day for an empty weekday is believed — and a printed RD is never checked

A blank cell is an ANSWER on Sunday (uncontracted) and a QUESTION Monday to Saturday, where unworked days are always stated explicitly
(`buildSafeEntries`; the contract is `.claude/rules/roster-import.md`). **On the AI's read of the PDF** (whenever the grid cannot place
every member; where it can, neither fault below can happen — `functions/roster-grid-read.js`):

- **An `RD` written for an empty weekday imports as a rest day**: the safety rests on the model obeying the prompt, and the geometry
  witness cannot refute it. **Who notices:** the admin, on the review table.
- **A printed duty read as `RD` in an OCCUPIED cell is not checked.**
- **Do not rebuild the cross-check on the column scan.** The scan uses `blank`, `OFF` and `-` interchangeably, so a scan `blank` is no
  evidence of an empty cell (`applyColumnScanCrossCheck`'s header, `functions/roster-parse-helpers.js`).

**Worth watching on a live Dispatch import.** Blank Mon–Sat cells are about 15% on Dispatch (people who work most of their week elsewhere),
and such a row's Sunday is unread too (`computeCellStates`), so a Dispatch import sends roughly a dozen rows to the review, each answerable
in place. If that proves tiresome, skipping a member blank Mon–Sat on a SECOND sheet wholesale is a product decision, not a bug.

### On the PDF path the Sunday scan outvotes the row read and the column scan

`applySundayScanCorrections` (`functions/roster-sunday-repair.js`) treats a row as slid when only the Sunday scan reads Sunday empty. A
single wrong Sunday-scan reading can therefore misplace a week, and the geometry witness, where it can read the grid, refuses most of
those. **Decision:** recorded, not changed — a lazily copied column scan agrees with a drifted row, and on that row the Sunday scan is the
only read that saw the empty cell. A grid read has no scan.

### The sheet's own week is checked only where its heading can be read

`checkSheetWeek` (`functions/roster-week-heading.js`) reads the printed `Week Ending: DD/MM/YYYY` heading and refuses a sheet for another
week before anything is written. **Unchecked:** a scanned sheet (no text layer), and a grid read that never settles within its budget. Then
the upload proceeds, the Functions log says "the sheet's own week was not checked", and only the admin catches a whole week out.

---

## Test coverage gaps

The suite is broad (`docs/FILE_INDEX.md` routes every suite). **Before adding behaviour to `firebase-client.js`, add the test with it.** A
gap found and not closed belongs here; the pull request template asks for exactly that.

**The coordinators have no unit tests — a DECISION, not a gap.** `calendar-app.js` and `admin-app.js` are what remains once the pure logic
is extracted, so a unit harness would mock the whole page. Their seams are wiring-tested instead: `e2e/calendar-day-detail.spec.js` pins
`personalActionsAllowed` at its call site, `e2e/admin-leave-booking.spec.js` pins `_syncMemberFor`, and `page-contract-parity.test.mjs` pins
every page calling `initErrorReporter`, `recordUsage` and `recordPageLatency` inside its auth barrier (a call before an identity is rejected
in silence, and the Error Log then looks healthy *because* it is broken).

## Error Log noise filters

`shouldReport` (`client-errors.js`) drops classes that are not this app's faults before the Firestore write; the list and each rule's
reasoning are beside it.

- **Who notices:** nobody — a real fault worded exactly like one of these is not logged; each is matched as narrowly as possible.
- **Rule: no filter without a test on BOTH sides** (`error-reporter.test.mjs`): too narrow leaves visible noise, too broad silently
  swallows real errors and the log looks healthy because it is broken.
- **What the log still cannot see:** an error on a page whose sign-in never settles (it is held, then dropped with the page — the rules take
  no record without an identity); a stylesheet or script that fails to load, and anything the browser's security policy blocks; Cloud
  Functions' own errors, which are in Cloud Logging only; and anything past the first ten from one page load (`error-reporter.js` header).

## Error handling — the silent catches

**A catch that does nothing is right only where its failure changes nothing a person needs to know.** The intended kinds: best-effort extras
(telemetry, warm-ups, an early token refresh, a repaint); browser storage refused; an optional platform call (a pointer release, a withdrawn
install prompt, a refused focus or history call, a missing API); a failure reported elsewhere by the function called; a barrier waiting on an
earlier step whose outcome is read next; an answer that may not be there (a non-JSON error body, nothing cached → `null`); clean-up of
something already gone; and the service worker's cache and update checks.

- **How to tell an intended one:** its reason is beside it, e.g. `catch { /* storage unavailable */ }`. **Give a new one its reason.** If no
  kind fits, log it (`console.warn('[tag] message:', e)`), and where a member lost something — a save, a document — the screen says so.
- **`console.warn` reaches DevTools, not the Error Log**, which records only what escapes (an uncaught error or unhandled rejection) and the
  slow-save notices (`error-reporter.js`).

---

## Whole-app audit — deferred findings (v17.54)

- **A payday or cut-off crossing a year boundary is filed under the wrong year (LATENT).** `getPaydaysAndCutoffs(year)` files an entry under
  the unshifted payday's year, but a paired cut-off (or a bank-holiday-shifted payday) can fall in the previous December, where
  `isPayday`/`isCutoffDate` miss it. **Unreachable under `MAX_YEAR = 2030`** (first bites ~2034). **Fix when extending `MAX_YEAR`**
  (`MAINTENANCE_CALENDAR.md`): key each entry by its own date's year, or have the year lookup also pull `year+1`'s first entry when its
  cut-off lands in `year`.

---

## The member claim — two optional console steps remain

A token's `name` is believed only on a PASSWORD sign-in at the email that name derives to, with the server-stamped `member` claim equal to it
(`isMember`, `firestore.rules`; `memberNameFromClaims`, `functions/member-identity.js`; AUTH_AND_SESSIONS.md invariant 19). An account
registered from the client carries nothing the rules or endpoints believe, and **Set up accounts takes back** an existing account at a roster
email with no custom claim.

**What remains is console hygiene, not a control** — neither grants anything, and neither can be checked from the repository:

- **Client sign-up** can be switched off.
- **Anonymous sign-in** is recorded as still enabled. Nothing signs in anonymously and the rules refuse it, so switching it off (Console →
  Authentication → Sign-in method) only removes it at source; check in a private window afterwards that the Calendar still loads.

Running Set up accounts promptly for a new starter is still good practice, but no longer the control.

## An iPhone on iOS 16.4–17.3 cannot draw the New CEA Link PDFs in the app

The viewer's PDF.js 6.5.438 (owner, 2 Dec 2026) needs Safari 17.4. Such a phone is told so before anything loads and pointed to "Open the PDF
on its own", or, installed from the mirror where that link would trap it, to the phone's browser (`libraryCanRun` / `unsupportedText`,
`pdf-viewer-core.js`). The rest of the app still supports 16.4.
