# MAINTENANCE_CALENDAR.md — dated obligations

*Not version-stamped; not a runtime asset.*

**This is the work that has a deadline whether or not anyone plans it.** `npm run expiries` lists the temporary code
that must go by a date, soonest first.

**Every row carries a WARNING POINT earlier than its deadline, deliberately.** "Must be done by
6 April" reliably becomes "started on 4 April". The warning date is the one to diary.

Nothing here is optional and nothing here is a feature. Product direction lives in `ROADMAP.md`.

**Rows cite stable IDs rather than restating them.** `VAL-*` rows live in `VALIDATION_REGISTER.md`
(a claim the app already makes on unchecked evidence); `EXC-*` rows live in `ARCHITECTURE.md` → §3
(deployed behaviour that differs from the documented target). A date here is the *when*; the ID is
the *what*, and it is written down once.

---

## Hard dates

| Warning point | Deadline | Work | Detail |
|---|---|---|---|
| **Now** — ask the clerks for it | **31 Dec 2026** | **One joiner's 2026 leave allowance is PROVISIONAL** (the Dispatcher who joined on 5 Oct 2026; the owner, 16 Dec 2026: ask the roster clerks). The `proRatedAL` is a day-count entered on the owner's word, because no copy of the clerks' workbook up to 16 Dec 2026 has a row for them. Replace it with the joining-year allowance the workbook gives, transcribed, never calculated (`/new-starter`, `/al-workbook`), reading the row as `docs/AL_WORKBOOK.md` §5 says. It matters this year: the January carry-back caps a day moved back by 2026's remaining days. A bump and release; no `npm run generate:copies` | `roster-member-data.js` (that joiner's `proRatedAL`) |
| **Now** — remind anyone with Pay figures there: they can be moved until 31 December | **Fri 1 Jan 2027** (owner, 26 Dec 2026: the address closes on 31 December, and `moved.html` says so) | **Turn GitHub Pages off**, by the ordered steps — the last of them, taking the old address out of the hourly checks, in the same change, or they report an outage. Then the app can move into a folder of its own (ROADMAP.md → Files and folders) | OPERATIONS_RARE.md → The Pages mirror |
| **Now** — ask the owner for the start day | **Fri 1 Jan 2027** | **The New CEA Link page needs the link's start day.** The code holds Sunday 17 January 2027 as a stand-in. Once the start day is agreed, set `START_DAY` and `START_DAY_CONFIRMED` in `newlink-config.js`, `CEA2027_ROSTER_REFERENCE_DATE` in `roster-data.js` (the same Sunday, at noon) and `docs/links-26/tooling/link.mjs` → `LINK_STARTS`; the pages' words follow. On that Sunday take `links-selector-2026` off `READ_AGAIN_IDS` (`notice-archive.js`): it asks which week they would start on. Until then neither page says the link has started, whatever the date | `newlink-config.js` header; NEW_LINK_START → The new link page |
| **Fri 18 Dec 2026** — the day it is paid | **Before the next change of grade** | **Hold the first payslip across a change of grade against the Pay Calculator (VAL-PAY-005).** The member whose grade changed on 22 Nov 2026 is paid on 18 Dec for 15 Nov–12 Dec, and the calculator prices its contracted hours by their days (VAL-PAY-005 has the figures). Compare the payslip's basic-pay lines. Priced the same way: mark VAL-PAY-005 confirmed. Priced otherwise: the decision "A grade has a date" reopens, with the payslip in hand. Delete this row either way. **Overdue, and still open: the owner was asked on 22 Dec 2026 and said not right now** | `docs/VALIDATION_REGISTER.md` → VAL-PAY-005; DECISIONS.md → A grade has a date |
| **Dec 2026** — once the start day is set | **The new link's first Sunday (Jan 2027)** | **Everyone is moved onto the new CEA link.** It is in the app as its own roster type, `cea2027`, with nobody on it: each colleague needs a dated `rosterChanges` entry (NEW_LINK_START → "When the new link starts"). **Never edit `weeklyRoster`, `MAIN_ROSTER_WEEKS` or `MAIN_ROSTER_REFERENCE_DATE` in place**: a pattern has no start date, so that redraws every day already worked and re-judges 2026's leave while the January carry-back reads it (`roster-data.test.mjs` pins every week and fails) | NEW_LINK_START → When the new link starts; `roster-cycle-data.js` header |
| **1 Jan 2027** — not before | **Mon 4 Jan 2027** — from the 5th `npm test` fails until it is gone, and nothing can be released | **Delete the Christmas 2026 background pattern** (owner, 1 Dec 2026: "until December 31st"). It stops showing by itself after 31 Dec, London time, so this is tidying, not a fix: delete `festive.js`, its import in `sw-register.js`, the `html.festive` rules in `shared-base.css` and `test/festive.test.mjs`, then `npm run generate:copies` (its FILE_INDEX row and export line, the worker's file list and the app pages' preloads), and this row. A served change, so it takes a version bump | `festive.js` (its header) |
| **First week of Jan 2027** | **Mid-Jan 2027** | **Read Signing in on the December App Speed card**, the first full month with the Calendar's in-place sign-in (v26.40) and v26.12's default-first password attempt. Compare its COUNT with November's before its colour: the in-place sign-in keeps only samples from a page watched since it loaded. And check that the forced set-password step still appears after a password reset, and that a held Huddle tap still opens after a sign-in (`calendar-access.js`, the in-place grant). | `LATENCY.md` → THE NOVEMBER READ |
| **Late Feb 2027** | **6 Apr 2027** | **Finish 2027/28's figures** (the year went in on 23 Dec 2026). When GOV.UK's "Rates and thresholds for employers 2027 to 2028" is out, check every 2027/28 figure in `paycalc-calc.js` against it, and replace the two last-year stand-ins (`standsIn`: Plan 4, and the Scottish bands voted in February) | KNOWN_LIMITATIONS → 2027/28: two figures are last year's |
| **Jan 2027** — ask the owner for a day | **None** — when it suits the owner | **Practise bringing a backup back**, which nobody has done. About an hour, most of it waiting; the owner has to do it | RECOVERY_RUNBOOK.md → 6. The RESTORE DRILL |
| **Mar 2027** | **None** | **Ask the owner whether New CEA Link and Links Selector still earn their place**, once the new link has settled | NEW_LINK_START.md → Who can open the Links Selector |
| **Mar 2027** — ask the owner whether each move still holds | **Not yet known** | **Two Mon–Fri moves with no end entry**, off dispatcher line 4 (29 Jun 2026) and line 9 (15 Nov 2026). Both `rosterChanges` entries move their member onto `fixedRoster[4]` (Mon–Fri 09:00–16:00, every bank holiday a rest day; owner, 13 Nov 2026), one row they SHARE, and nothing ends either, so each calendar shows that pattern until another entry does. To end one, ADD a `rosterChanges` entry dated from the change — never delete the existing one, which redraws every date since the move. Decide first which line the member takes: both old lines are held by somebody else now (a rotating target's `currentWeek` is REFERENCE-ANCHORED, `.claude/rules/roster-data.md`) | `roster-member-data.js` (both entries) |
| **Jul 2027** | **28 Sep 2027** — the earliest it can go; Anthropic gives 60 days' notice | **The roster import's AI model may be retired.** After that an upload fails whenever the sheet's grid does not place everyone (a member off the sheet, a changed layout); the rest need no AI. Move `MODEL_REQUEST` to its successor and read a few real rosters with it before it ships | `functions/roster-prompt.js`; Anthropic's model deprecations page |
| **Jan 2028** | **30 Apr 2028** | **Node.js 24 reaches end of life** (Google retires the `nodejs24` Cloud Functions runtime on 31 Oct 2028). Every CI job pins `node-version: '24'`, and the Cloud Functions run on it (`functions/package.json` `engines`). Do the same with the next LTS: check Firebase offers it for Cloud Functions, then move the runtime and every job together. The PR job runs the Functions suites on the deployed runtime on purpose (README.md → "The test lanes"), so the two must not drift apart | `.github/workflows/`; `functions/package.json` |
| **Nov 2027** — once the Budget sets them | **Sat 4 Mar 2028** | **2028/29 Pay Calculator rollover — live before Sunday 5 March, not by 6 April**: its first payslip, paid on 7 April 2028, pays for shifts from that Sunday. Until it is in, the list of payslips stops at 10 March 2028, and only a link naming the missing payslip says the calculator does not have it | `docs/PAYCALC_REFERENCE.md` → The tax year rollover |
| **Mid-2028** | **End 2028** | **`MAX_YEAR` 2030 → 2032.** Add the new years to the bank-holiday list `roster-data.test.mjs` pins (it fails until they are there), and check gov.uk for a one-off holiday in those years (`SPECIAL_BANK_HOLIDAYS`), *first* — the standard holidays are computed, and the faith calendars that once needed yearly data went at v13.23. Then raise the constant (the server copy no longer carries it, so no regeneration is needed) | KNOWN_LIMITATIONS → Past 2030, a payday or cut-off near New Year could be missed  |
| When the next RMT award is announced, and when it lands | — | **The Pay Calculator's new rates, London Allowance and pension step**, from the award payslip AND the one before it (evidence class B; never a rumoured figure). Then **check the back-pay lump against the itemised arrears**: that comparison is what found the accrual 19% high (VAL-PAY-001) | `docs/PAYCALC_REFERENCE.md` → When the NEXT award is announced, and Current rates |

---

## Trigger points — watch a number, act before it is reached

| Watch | Act at | Work |
|---|---|---|
| `overrides` document count | Design the archive at **~4,000**; it must land before **~5,000** | Query cost and client cache size both grow with it. A watch item today — no action needed yet, but the design should not start at 4,900 |
| One-time codes in use (Operations → Account status → Give a code) | **Sat 9 Jan 2027** — two weeks from v31.17 (26 Dec 2026), which shipped the screens | Give the owner that day's figures (`passwordStatus`, `neverSignedIn`) and ask for their yes to Track C5 — retire the surname (closes `EXC-005`). Irreversible: `SECURITY_RELEASE_PLAN.md` → "C5 — retiring the surname" |
| App Speed card, calendar tail | Material drift | A measured input, deliberately **not** a trigger for a build step — `DECISIONS.md` → "No build step" says what would reopen that, and `LATENCY.md` → Phase 3 holds the reading that would justify acting |

---

## Recurring reviews

| Cadence | Review | Where |
|---|---|---|
| **Guide reviews** — each month | Every `GUIDE_SOURCES.md` row whose `Next` month has come: re-read its source and move its `Next`. `guide-sources.test.mjs` names the rows due this month and next, and any overdue, in CI logs (a nudge, never a failure: a date must not break unrelated commits) | `GUIDE_SOURCES.md` |
| **Before 6 April** | Pay thresholds — income tax, NI, student loan, Scottish bands (Mar 2027), and the pay rates (Apr 2027) | `GUIDE_SOURCES.md` (`pay-*` rows) |
| **Each November** | **One-off bank holidays:** check gov.uk's list for an extra bank holiday announced for any year from `MIN_YEAR` to `MAX_YEAR` (a jubilee, a coronation). Add it to `SPECIAL_BANK_HOLIDAYS` (`roster-data.js`) and to that year's list in `roster-data.test.mjs`. Missed, the day is not marked on the Calendar, a payday that falls on it is not moved, and the pay fill does not route its hours. **Nov 2026: done on 11 Nov, nothing to add.** gov.uk's England and Wales feed (`https://www.gov.uk/bank-holidays.json`) runs 2019–2028 and matches `getBankHolidays()` exactly for 2024–2028, substitute days included. It does not list 2029–2030 yet, and no extra day has been announced for them; press reports of a campaign for an extra day in 2027 found no government decision. **Next: Nov 2027** | `roster-data.js` → `SPECIAL_BANK_HOLIDAYS` |
| **Each new leave workbook, and every January** | **Allowances from the sheet** (owner, 30 Nov 2026): a Dispatcher's days in lieu, a joiner's first year and any other allowance the sheet gives that differs from the app's now come in through **Operations → Annual Leave sheet**. Check the new copy there; each person whose allowance differs shows the sheet's figure against the app's, and confirming them sets it (Firestore `alAllowances`, read by every page). **2027: do not confirm a Dispatcher shown at 24 until AL_WORKBOOK.md §10 question 19 is answered.** From 1 January a year with no stored figure reads the code's (22 for a Dispatcher) until that year's sheet is saved. **A person whose year holds a worked Boxing Day's day in lieu is not set**: whether the sheet's allowance already includes that day is unknown (AL_WORKBOOK.md §10 question 13), so ask the clerks. **Typing `lieuDays` or `proRatedAL` into the member table is only the fallback** for a page that cannot read the stored figures — leave a worked 26 December out of a hand-typed `lieuDays` (the app adds it itself); a substitute bank holiday (Mon 28 Dec 2026) stays in | Operations → Annual Leave sheet; `al-contract.js` header; `docs/AL_WORKBOOK.md` §9 |
| **Monthly, 1st** | Remove notices posted > 180 days ago | `npm run expiries` lists what is due, and `/new-notice` (“Retire one”) says how. **The day after a notice's `@removeAfter` date `npm test` fails, so nothing can be released until it is gone** |
| **Every 0.10 version** | Re-stamp the versioned docs (the list is `DOC_STAMPS` in `scripts/doc-stamps.mjs`) | Enforced by `sw-asset-check.test.mjs` and `githooks/pre-commit` |
| **Occasionally, and after any hosting/CSP/API-key change** | Deployment health check on the LIVE URLs in a fresh private window | CLAUDE.md → Deployment health check |
| **Quarterly** (next Feb 2027) | **The dependencies the update bot does not raise**, each for the reason `.github/dependabot.yml` gives. **Take the newest release that has been out for two weeks**, the bot's own cooldown (owner, 24 Nov 2026): a release that has to be withdrawn usually is, within days, so a newer one waits for the next round. The list: the Cloud Functions' (`npm outdated --prefix functions`, and `npm audit --omit=dev --prefix functions`; any change there needs an app version bump), the Firebase web SDK (move the root `firebase` package's exact pin — the one the rules tests and the type-checker use — and its lockfile, then `npm run generate:copies`, which writes `firebase-client.js`'s URLs, `FIREBASE_SDK_VERSION` in `service-worker.js` and every page's SDK preloads), the vendored DOMPurify (the `npm pack` recipe in `scripts/generate-sri.mjs`'s header; `dependency-pin-parity.test.mjs` pins its version and bytes), Mammoth (move `functions/package.json`'s exact pin and its lockfile, `npm run generate:copies` — which writes huddle.js's URL and the CSP — then `node scripts/generate-sri.mjs --apply`), `pdfjs-dist` (both manifests, exactly, and the `@napi-rs/canvas` override with it; the PDF viewer's own copy is re-vendored into a new `pdfjs/<version>/` folder, by the recipe in `dependency-pin-parity.test.mjs`) and Playwright (it moves with the dev container's pre-installed browsers) | `.github/dependabot.yml`; KNOWN_LIMITATIONS → Development-tool advisories |

---

## After every new starter

Not dated, but repeatedly missed, and nothing tells you:

- **Work email.** Nothing prompts for it. It is a step in `/new-starter` (Operations → Account
  status → Set email), and the member can add it in Settings → Work Email, but if both are missed the
  account simply has no email on file **and nothing says so**. The Account status card's
  "No work email" line is the only place it shows.
- **`npm run generate:copies`** in the same commit as the roster-data change (every grade,
  Management included — the same file holds the login list and the role lists) — without it a new
  CEA, CES or Dispatcher's shifts are silently excluded from every roster PDF import, and a new
  manager gets no login. CI-locked, so this one does fail loudly.
- **Operations → Set up accounts** after deploy, or the account holds no claim.

If joiners ever become frequent enough that the email step is missed repeatedly, the fix is a count
chip on that card — not a return of the modal.
