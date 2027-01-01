# Marylebone Roster

A staff roster app for Chiltern Railways' Marylebone station: shifts, annual leave, a pay
estimator, and the daily operational documents. It is an offline-first
Progressive Web App — **vanilla JavaScript with no framework and no build step** — served as static
files, with Firebase (Auth, Firestore, Storage, Cloud Functions) behind it.

There is no `dist/`, no bundler and no transpile step: what is in the repository is what runs in the
browser, less its comments. That is a deliberate trade; when it would be revisited is in
`CLAUDE.md` → "When a build step earns its keep".

## Reviewing this repository without installing anything

**The test suite runs on nothing but Node** (and `bash`, `git` and `jq`, for the tests of the release steps). From a bare checkout or an unzipped archive,
with no `node_modules` anywhere:

```
npm test                        # the default suite: hygiene + parse + unit
node scripts/test-nodeps.mjs    # every suite that needs no install, and it prints how many
```

Both print their own totals. The second also names the suites it skips, and does not need npm at all. Almost none of
the tests depend on an install, whatever a failed install in a sandbox suggests.

### What genuinely needs an install, and what each lane buys

| Lane | Command | Needs |
|---|---|---|
| Cloud Functions handlers | `npm run test:functions` | `cd functions && npm ci` — these `require()` the real Firebase Admin SDK, and the roster-geometry suite drives the real PDF parser |
| Security rules | `npm run test:rules` | the Firebase emulator binary, plus a root `npm ci` |
| Lint, browser tests | `npm run lint` · `npm run test:e2e` | a root `npm ci` |
| Typecheck — the pages, the service worker AND the Cloud Functions | `npm run typecheck` | a root `npm ci` and `cd functions && npm ci` — the Functions' types are firebase-admin's, firebase-functions' and Node's own |
| Signed-in browser journeys | `npm run test:signed-in` | Java 25 for the Firestore emulator, a root `npm ci`, `cd functions && npm ci`, and Playwright's Chromium and WebKit |

With a root install and the Functions install, `npm run check` is the full pre-push gate: lint, typecheck, then `npm test`.

### Do not substitute `npx tsc`

`npm run typecheck` runs the TypeScript version this project pins against four `strict` projects:
`jsconfig.json` (the pages), `scripts/jsconfig.sw.json` (the worker), `scripts/jsconfig.helpers.json` (scripts and
test helpers) and `functions/jsconfig.json` (the Functions, on Node). If that compiler or the Functions' own install is
missing, the command **refuses and says so** rather than reaching for `npx`: an unpinned compiler on a tree with no
`node_modules` reports packages that were never installed as errors, which look like application defects and are not.

What each project covers: `typecheck-scope.test.mjs`; the `{any}` left in each file: `any-ratchet.test.mjs`.

### There are no secrets in this tree

The repository is public and holds no credentials. Deploys authenticate through Workload Identity
Federation rather than a stored key; the Firebase API key is referrer-restricted; the retired
staff PIN's secret was destroyed on 26 November 2026 (OPERATIONS_RARE.md → "The staff PIN
(retired)"). Keeping its digits out of the repository — and
out of the record of its retirement — is a rule, not a guard.

## The test lanes

What each lane proves, and what it cannot see. `CLAUDE.md` lists the commands; this is the detail
behind them.

**A test joins a lane by saying so, in one line near its top: `// @lane unit`** (or `hygiene`,
`functions`, `rules`, `parse`, `payslip-local`; a file may name several). Each npm script runs
`scripts/run-tests.mjs --lane <lane>`, which reads those lines (`scripts/test-lanes.mjs`), so adding a
test edits no shared list. A file with no tag, or a lane misspelt, fails `doc-parity.test.mjs`. The
lane is a choice: one that mocks a module (`mock.module`) needs `unit`, for its flag.

**A stand-in must behave like what it stands in for** (12 Dec 2026): a unit test's page is a real DOM
from `test/fake-dom.mjs` (linkedom, vendored: nothing to install), drawn from the page's own markup where it can be, and
`fake-dom-ratchet.test.mjs` caps the hand-built selector fakes left; both Firebase fakes hold an
offline write until the connection returns, and refuse a field that is `undefined`, as the real SDK does. The browser
suites' one (`test-fixtures/e2e-firebase-stub.js`, which documents its knobs) lets the seeded member read and write only
what the rules would. Every browser lane runs on London time.

**When a test that reads source text breaks on wording or layout alone, fix the test, not only its
string.** Test what the app DOES where you can: drive the real module (`notifCardWords` over every
device, not two literals copied from its source). Where only the source can be read, read it as
structure: the element by its id, the call's own argument with its braces balanced, one name on an
import line rather than the whole list. Then prove it still bites with `scripts/mutate.mjs`, and that
a harmless rewording now passes. **Keep the exact text only where the text IS the contract**: an
owner-decided sentence, the payslip line names, the wording conventions in `CLAUDE.md` ("Change a
Shift", "Absent", "Year to Date").

- **`npm test`** — `test:hygiene` + `test:parse` + `test:unit`: every file in `test/` except the
  `test:rules` suites and the `test:functions` suites that need `functions/node_modules`, on a bare
  checkout with nothing installed (above). `roster-parse-helpers` is pure, so it runs in both lanes.
- **`npm run test:nodeps`** — every suite that needs
  nothing installed. It prints how many suites it runs and which it skips, and its exclusion list is
  DERIVED from the `functions` and `rules` lanes (`scripts/test-lanes.mjs`), so nothing here restates either. It
  gates every branch and pull request as the `nodeps` job in `e2e.yml`, which runs it with NO
  `npm ci` and fails if `node_modules` exists at all — the absence is the test. A list the
  no-install suites need lives in a file that imports nothing (`e2e/touch-projects.js`), never in
  `e2e/helpers.js`, which imports `@playwright/test`.
- **The `test:payslip-local` script** — the real-payslip regression, which REQUIRES the gitignored
  fixture and FAILS without it. `npm test` skips that regression honestly when the fixture is absent,
  which is right for a public lane and means a green run cannot tell you whether the comparison RAN;
  this one can. Owner's checkout only, by design — run it before any pay-maths release
  (`.claude/rules/paycalc.md` → Example payslips).
- **`npm run test:functions`** — the Cloud Functions handler and roster-parser suites (every suite whose
  `// @lane` line names `functions`; it needs `functions/node_modules`). It gates every branch and
  pull request as the `functions` job in `e2e.yml`, on Node 24, the runtime `functions/package.json`
  declares.
- **`npm run test:rules`** — the Firestore and Storage security rules against the emulator, which
  starts automatically. It needs Java 25 (`firebase-tools` 16), whose `sun.misc.Unsafe` warning at the start is
  Google's and harmless. If it ever fails to CONNECT after a dependency change, look first at the `@grpc/grpc-js` version Firestore resolves to.
- **`npm run test:for`** — which tests THIS change needs, read out of the code (`scripts/tests-for.mjs`): the lanes, the browser
  specs to run first, and the rest. Each command runs both sizes: a fault only the phone tests see is the one a hand-picked
  list misses. It decides nothing on GitHub, which runs everything.
- **`npm run test:e2e`** — the smoke suite in real headless Chromium (the dev environment's own
  build only if it matches Playwright's; where it is older, run from a scratch config that imports the project's, with `testDir` and the web
  server's `cwd` absolute and `executablePath: '/opt/pw-browsers/chromium'`, and never commit it). The axe-core accessibility gate (WCAG A/AA, several states
  per page) runs inside it and is BLOCKING: `playwright.config.mjs` leaves out the csp, visual,
  offline, live, signed-in and notice-photo specs, not axe. **`npm run test:a11y`** runs that gate on its own; the baseline and triage
  are `docs/A11Y_BASELINE.md`.
- **`npm run test:csp`** — the deployed-CSP proof. It serves the app through the Firebase Hosting
  emulator with the real `firebase.json` header applied and asserts that real Chromium refuses
  nothing the app loads: the runtime counterpart to the static `csp-hygiene.test.mjs`. Not part of
  `npm test`; gated in CI as the `csp` job.
- **`npm run test:visual`** — clock-pinned, Firebase-stubbed, fixed-member screenshots of every key
  surface, compared against committed PNGs in `e2e/visual-baselines/`. It locks page composition (the
  accepted desktop voids included) against silent CSS and layout drift. It is sensitive to the
  environment, so it gates nothing: in branch CI it is REPORT-ONLY (`visual` in `e2e.yml`), green whether or not
  anything drifted. **Read the check named `visual baselines`, not `visual`**: it is `neutral` when baselines drifted
  (which does not block a merge) and `success` when they match, and one comment on the pull request names them.
  The baselines are CI's render, and a container's
  breaks some lines of Inter differently even on the same browser build, so when the lane and a picture drawn here
  disagree, believe the lane, and take them from the PR's artifacts:
  **`npm run test:visual:from-pr -- <PR>`** fetches both sets, checks digests and copies CI's render of each
  failed screenshot over its baseline; it stops for you to look (`--commit` to commit). With no folder,
  `npm run test:visual:refresh` redraws the failed ones from this machine's render, which is for
  looking, not committing. Keep
  `-- --update-snapshots=all` for a deliberate sweep of drift inside the tolerance, then run
  `git status e2e/visual-baselines/` and revert anything you cannot explain. **The tolerance can
  hide a changed line of words** (a changed hint once moved 1,119 pixels against an allowance of
  1,152 — 0.1% at 1280×900). Words are
  the browser tests' to check, so when a hint or a label changes, redraw its screenshots from CI's
  render on purpose: CI writes a render only for a screenshot that fails or is missing, so take the
  stale baseline out, push, and commit what the next run draws.
- **`npm run test:visual:webkit`** — the same idea under Safari's engine, as a deliberately small set
  (config `playwright.visual-webkit.mjs`, baselines under `e2e/visual-baselines/webkit/` — a
  different engine's pixels, which will never equal their Chromium twins). **The mobile month grid is
  deliberately left out:** its fractional columns are no more stable here than in Chromium, and
  a flaky baseline is worse than none, so the Calendar is represented by the day panel. Report-only
  in branch CI, with a check of its own (`visual baselines (webkit)`).
- **`npm run test:webkit`** — the smoke suite under Safari's engine. Branch CI runs it on the iPhone project, and on desktop Safari
  only the browser tests the branch changed; the rest of desktop Safari runs nightly (`webkit-nightly.yml`). The deploy gate runs
  one file of it, `e2e/every-page.spec.js`, on the iPhone project (`docs/DECISIONS.md` → A few Safari
  tests gate the release). **The browser is not in a fresh dev
  container:** `npx playwright install webkit && npx playwright install-deps webkit`. The second step
  is apt, so it needs root; without it the launch dies listing missing shared objects, which reads
  like "unsupported". The standing "do not run playwright install" advice is about CHROMIUM, which IS
  pre-installed — it is not a ban on installing WebKit.
  **How to read a red `webkit` job:** an engine difference fails both attempts, so red means something. CI retries once, and before
  a merge a pass only on retry fails the run too, unless the local server
  dropped the connection (`e2e/flaky-reporter.mjs`). Different names failing between runs is a flake; the same test again is a
  fault (`playwright.webkit.mjs` has the one case that gets this wrong). A pass on retry can be a real bug: give it one run that logs before
  calling it a flake. **Never skip a test on WebKit.** The lane is the iPhone Pro size staff carry under the iPhone 13 descriptor, upright: only
  `iphone-audit.spec.js` turns the busiest pages on their side, and Playwright's Linux WebKit reports every safe-area inset as zero.
- **`npm run test:signed-in`** — the app's REAL Firebase SDK, signed in, against the Auth, Firestore
  and Functions emulators, under the real security rules and the real Cloud Functions, on both phone
  engines. Every other browser lane stubs the SDK and the rules suite tests the rules on their own, so
  this is the one place the app, the SDK, the rules and the server meet before production: a first
  sign-in and the forced password change, a day of leave saved, reloaded and drawn on the Calendar, a
  colleague's day refused, a manager recording on behalf, a save with no signal, a delete made just
  after the signal returns while that save is still queued, Back after signing out, and the sign-in audit's journeys: a real admin reset
  and the member's phone opened again, a token renewal refused mid-save, the silent surname re-sign-in,
  a disabled leaver, "Can't get in?", a new password from Settings, two tabs signing out, a browser
  restart (the member kept) and a new password whose record is still on its way
  (`e2e/signed-in.spec.js`). `scripts/signed-in.mjs` builds a
  throwaway Firebase project folder in the temp directory — the emulator settings from `firebase.json`,
  a placeholder for every secret the functions declare, never a real one — and writes nothing into
  the checkout. Each page keeps
  its own CSP, widened only by the emulators' addresses. **What it cannot see** is what only
  production has: the API key's allowed sites, the rules as DEPLOYED rather than as committed, Web
  Push, the service worker (blocked, so every request reaches the routes) and the Pages mirror. Nor
  a page brought back from the back/forward cache: Playwright launches Chrome with that cache off,
  so Back always loads afresh here. That guard is `page-session.test.mjs` and `e2e/auth.spec.js`,
  which send the restore event themselves.
  Branch CI runs both engines as the `signed-in` job. Both halves also gate the Hosting deploy, on the
  tree being released (`deploy-hosting.yml`): Android Chrome in its `signed-in` job, and the iPhone in
  its `safari` job. Behind a proxy, run
  `npx firebase setup:emulators:firestore` once first (the script's header says why).
- **`npm run test:live`** — the deployment health check in `CLAUDE.md`, run against the real site:
  the root and two sub-pages of the main address, asserting served, splash down, something usable and
  no console errors, and that the closed Pages mirror sends a phone and a computer to "We've moved". Opt-in, and it gates nothing: the network and whatever is deployed right now are not
  properties of the branch under test. Run it after every deploying merge, once both Deploy Firebase
  Hosting and the Pages mirror's deploy that follows it have finished, and in a review.
  **It prints its mode per page.** `DIRECT` is the full check;
  `RELAYED` means the browser could not complete TLS to the open internet, so each request was fetched
  with curl and fulfilled into the page — real bytes, real headers, real parsing, but the API-key
  HTTP-referrer restriction and a live Firebase round trip are NOT covered. Do not read a relayed pass
  as the whole check. It also runs on a schedule (`live-health.yml`, about three times a day on a GitHub runner)
  with `LIVE_REQUIRE_DIRECT=1`, so a run that would have to relay FAILS instead of passing weakly; a
  page still failing when the check looks again a minute later is reported on the `deploy-failure`
  issue thread, and one that has cleared by then is only noted on the run. The hourly
  `production-currency.yml` asks a different question — whether the served version matches `main` —
  which a stuck splash answers "yes" to.
- **`npm run test:mutation`** — `scripts/mutation-sweep.mjs`: every entry in
  `scripts/mutation-manifest.mjs` (a WIRING line on a path that moves money, decides access or names
  a person) broken in turn through `scripts/mutate.mjs`, with the narrowest Node suite that should
  notice run before and after. It fails when a mutant SURVIVES — a line no test would notice
  breaking — or gives no verdict. Weekly and non-blocking in `mutation.yml`: a survivor is a test to write,
  not a release to hold. It needs `npm ci` and `npm ci --prefix functions`; a line only a browser can see is
  not listed. A STALE entry (its line edited away) does not wait for the schedule: `npm test` runs the
  sweep's `--check-only` (`mutation-sweep-script.test.mjs`), so re-aim the entry in the same commit.
- **`npm run test:break -- <script.js>`** — `scripts/break-report.mjs`: every simple fault the script can
  hold (an operator swapped, a guard forced, a call removed, a string changed), each made in a COPY of
  the repository outside the tree, with the script's own Node tests run on it and the TESTS that failed
  recorded. It answers which tests catch a fault no other test catches, and
  which faults nothing catches. Run by hand, before and after reshaping tests: `--compare <the earlier
  results>` fails on any fault caught before and missed now. Minutes for one script;
  it needs `npm ci`, and is not in CI. A fault nothing catches is a line to READ: some change nothing
  a person could see.
- **At a later date** — `date-ahead.yml` runs `npm test` and `test:functions` weekly as if at the next New Year
  and three months on. Locally: `TEST_NOW=2027-01-02T10:00:00Z NODE_OPTIONS=--import=$PWD/scripts/shift-clock.mjs
  npm test` (the Node clock only; its header lists what it does not move).
- **`npm run test:offline`** — `e2e/offline.spec.js` under `playwright.offline.mjs`: the service
  worker's offline-first paths with the network cut. Not in `npm test`; `e2e.yml` runs it on every
  change, and it must pass.
- **`npm run ratchets:update`** — lowers the six size ratchets' figures to each test's own rule; `-- --check`
  writes nothing and exits 1 if a figure is due. **`-- --raise '<entry>' --why '<reason>'`** raises one document's or
  suite's by that rule, so the next change has room: never by hand to the exact size.

**Run one Playwright lane at a time, and do not switch branches under one.** The suites share a dev
server and `test-results/`, so a concurrent run reads false reds and a branch switch invalidates the
run.

**A local browser run tests only this checkout.** Each checkout's dev-server port comes from its path,
and two checkouts can land on the same one, so before the first test a run checks that the server it
found serves this checkout's files, and stops if not (`e2e/server-identity.mjs`).
`E2E_DEV_PORT=<port>` pins this checkout to another port.

## Where to read next

| Document | What it is |
|---|---|
| `docs/ARCHITECTURE.md` | **the index** — which document is authoritative for each subject, and where what is deployed differs from what is documented. Start here |
| `CLAUDE.md` | the working manual: architecture decisions, conventions, change impact (the data model is `docs/DATA_MODEL.md`) |
| `docs/FILE_INDEX.md` | the file catalogue: which file a task needs, what each file is, its exports |
| `docs/OPERATIONS_REFERENCE.md` | how the app is run day to day; it opens with where the uploads, the rare jobs and the new link are |
| `docs/KNOWN_LIMITATIONS.md` | what is wrong or deferred, and why |
| `docs/OWNER_GUIDE.md` | **start here if you run the app** — the plain-English guide to the routine, the problems and the dates |
| `docs/RECOVERY_RUNBOOK.md` | backup, rollback and incident playbooks |

Feature behaviour is stated as numbered invariants in `docs/CALENDAR_DATA.md`, `docs/AUTH_AND_SESSIONS.md`
and the rule files under `.claude/rules/`. Design reasoning lives in each
module's own header, next to the code it constrains, rather than being copied into these documents.
