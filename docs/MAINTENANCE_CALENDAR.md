# MAINTENANCE_CALENDAR.md — dated obligations

*Not version-stamped; not a runtime asset.*

**This is the work that has a deadline whether or not anyone plans it.** It belongs here rather than
in KNOWN_LIMITATIONS.md prose or GUIDE_SOURCES.md rows: those files are read when investigating
something, and a tax-year rollover is not something you investigate — it either happened in time or
it did not.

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
| **Late Nov 2026** — ask the clerks for it | **31 Dec 2026** | **J. Bangi's 2026 leave allowance is PROVISIONAL** (Dispatcher, joined 5 Oct 2026; the owner, 16 Dec 2026: ask the roster clerks) — the `proRatedAL` is a day-count entered on the owner's word (8 Nov 2026), held until the clerks' workbook carries a row for them, which no copy has yet (none up to the copy uploaded on 16 Dec 2026 has one; the other joiner's was transcribed from it on 29 Nov). Replace it with the joining-year allowance the workbook gives, transcribed, never calculated (`/new-starter`, `/al-workbook`). Read the row as `docs/AL_WORKBOOK.md` §5 says: a recent joiner's `AL allowance` column can hold the FULL grade figure, with the reduction carried in the next column. It matters this year because the January carry-back already caps a day moved back by 2026's remaining days. A bump and release; no `npm run generate:roster-members` (the server copy carries no `proRatedAL`) | `roster-member-data.js` (J. Bangi's `proRatedAL`) |
| **Mid-Dec 2026** — ask the owner for the outcome | **Fri 1 Jan 2027** | **The New CEA Link page needs the link's start day.** The outcome is in: `CHOSEN` is 'Balanced V6' (v28.43). Once the start day is agreed, set `START_DAY` and `START_DAY_CONFIRMED` in `newlink-config.js` and `docs/links-26/tooling/link.mjs` → `LINK_STARTS`; the pages' words follow | `newlink-config.js` header; OPERATIONS_REFERENCE → The new link page |
| **Fri 18 Dec 2026** — the day it is paid | **Before the next change of grade** | **Hold the first payslip across a change of grade against the Pay Calculator (VAL-PAY-005).** The member whose grade changed on 22 Nov 2026 is paid on 18 Dec for 15 Nov–12 Dec, and the calculator prices its contracted hours by their days (VAL-PAY-005 has the figures). Compare the payslip's basic-pay lines. Priced the same way: mark VAL-PAY-005 confirmed. Priced otherwise: the decision "A grade has a date" reopens, with the payslip in hand. Delete this row either way | `docs/VALIDATION_REGISTER.md` → VAL-PAY-005; DECISIONS.md → A grade has a date |
| **Dec 2026** — once the start day is set | **The new link's first Sunday (Jan 2027)** | **The new CEA link goes into the roster** — as its own roster type, with each colleague moved by a dated `rosterChanges` entry (OPERATIONS_REFERENCE → "When the new link starts"). **Never edit `weeklyRoster`, `MAIN_ROSTER_WEEKS` or `MAIN_ROSTER_REFERENCE_DATE` in place**: a pattern has no start date, so that redraws every day already worked and re-judges 2026's leave while the January carry-back reads it (`roster-data.test.mjs` pins every week and fails) | OPERATIONS_REFERENCE → When the new link starts; `roster-cycle-data.js` header |
| **1 Jan 2027** — not before | **Mon 4 Jan 2027** — from the 5th `npm test` fails until it is gone, and nothing can be released | **Delete the Christmas 2026 background pattern** (owner, 1 Dec 2026: "until December 31st"). It stops showing by itself after 31 Dec, London time, so this is tidying, not a fix: delete `festive.js`, its import in `sw-register.js`, the `html.festive body` rule (and its print line) in `shared-base.css` and `test/festive.test.mjs`, then `npm run generate:file-index` (its FILE_INDEX row and export line) and `npm run generate:copies` (the worker's file list and three pages' preloads), and this row. A served change, so it takes a version bump | `festive.js` (its header) |
| **First week of Jan 2027** | **Mid-Jan 2027** | **Read Signing in on the December App Speed card**, the first full month with the Calendar's in-place sign-in (v26.40) and v26.12's default-first password attempt. Compare its COUNT with November's before its colour: the in-place sign-in keeps only samples from a page watched since it loaded (`LATENCY.md` → THE NOVEMBER READ). And check that the forced set-password step still appears after a password reset, and that a held Huddle tap still opens after a sign-in (`calendar-access.js`, the in-place grant). |
| **Feb 2027** | **Sat 6 Mar 2027** | **2027/28 Pay Calculator rollover — live before Sunday 7 March, not by 6 April.** The first 2027/28 payslip, paid on 9 April, pays for shifts from Sunday 7 March, a month before the tax year starts. ONE file: `paycalc-calc.js` holds `TAX_YEARS` and the tax/NI/student-loan thresholds, and **the period selector extends with `TAX_YEARS`** (`LAST_OFFSET` in `paycalc-periods.js` reads its last row since Nov 2026 — nothing to raise by hand; the steps and the test that catches each miss are `docs/PAYCALC_REFERENCE.md` → "The tax year rollover"). `ANCHOR_DATE` never moves (every saved payslip is keyed by `48 + offset`, so moving it re-dates them all), and `FIRST_OFFSET` never rises in passing (the pension opt-out start, the student-loan stop and the Year to Date source are stored as payslip numbers; retiring a year takes its own decision and a migration). Add 2027/28 to `TAX_YEARS` WITHOUT `rateUnconfirmed`: that flag, and the year's percentage in `PENDING_AWARD_PCT` (`paycalc-backpay.js`), are for an award once it is ANNOUNCED (`docs/PAYCALC_REFERENCE.md` → When the NEXT award is announced). **The selector runs out at ≈ P62 (the 12 Mar 2027 payslip, whose shifts end on Saturday 6 March).** From 7 March a member working towards the 9 April payslip cannot open it, and opened from the drawer the calculator does not say so: it opens on the last payslip it holds, already paid from 12 March. Only a link naming the missing payslip — the pay reminder on its 3 April cut-off, or the Calendar's 💷 Pay with April on screen — gets a line saying the calculator does not have it | KNOWN_LIMITATIONS → The pay-period grid ends on 12 Mar 2027; `docs/PAYCALC_REFERENCE.md` |
| **Mar 2027** — ask the owner whether each move still holds | **Not yet known** | **Three Mon–Fri moves with no end entry.** S. Boyle moved off main line 10 on 28 Jun 2026 (K. Jedlinski's until 21 Nov 2026, M. Campbell's from 22 Nov), S. Faure off dispatcher line 4 on 29 Jun 2026 (B. Toth's now) and A. Atkins off dispatcher line 9 on 15 Nov 2026 (A. Guinea's now), all three onto `fixedRoster[4]` (Mon–Fri 09:00–16:00, every bank holiday a rest day; owner, 13 Nov 2026), one row the three SHARE; each through a `rosterChanges` entry. Nothing ends any of the moves, so each calendar shows that pattern every week until another entry does. To end one, ADD a `rosterChanges` entry dated from the change — never delete the existing one, which redraws every date since the move. Decide first which line the member takes, since all three old lines are held (a rotating target's `currentWeek` is REFERENCE-ANCHORED, `.claude/rules/roster-data.md`) | `roster-member-data.js` (all three entries) |
| **Jan 2028** | **30 Apr 2028** | **Node.js 24 reaches end of life** (Google retires the `nodejs24` Cloud Functions runtime on 31 Oct 2028). Every CI job pins `node-version: '24'`, and the Cloud Functions run on it (`functions/package.json` `engines`). Do the same with the next LTS: check Firebase offers it for Cloud Functions, then move the runtime and every job together. The PR job runs the Functions suites on the deployed runtime on purpose (CLAUDE.md → `test:functions`), so the two must not drift apart | `.github/workflows/`; `functions/package.json` |
| **Mid-2028** | **End 2028** | **`MAX_YEAR` 2030 → 2032.** Add the new years to the bank-holiday list `roster-data.test.mjs` pins (it fails until they are there), and check gov.uk for a one-off holiday in those years (`SPECIAL_BANK_HOLIDAYS`), *first* — the standard holidays are computed, and the faith calendars that once needed yearly data went at v13.23. Then raise the constant (the server copy no longer carries it, so no regeneration is needed) | KNOWN_LIMITATIONS → Time-boxed maintenance |
| When the next RMT award lands | — | **Update `AWARD_RATES`** with the confirmed rates (`GRADES` derives its default from it and from `PENSION_STEPS`). Evidence class B required — do not enter a rumoured figure. **AND READ THE `Smart RPS CR Scheme` LINES** on the award payslip AND the one before it: a pay award moves the pension too, and `PENSION_STEPS` needs a step from that payslip or every later payslip defaults low. The step can begin inside the earlier payslip, printed as two lines — the 2026/27 rise did (PAYCALC_REFERENCE.md → Current rates), and that payslip carries their total. **AND RE-CHECK THE BACK-PAY LUMP against the itemised arrears** — that comparison is what found the accrual 19% high (`awardWindowFactor`, VAL-PAY-001) | `docs/PAYCALC_REFERENCE.md` · `paycalc-calc.js` (`PENSION_STEPS`) |

---

## Trigger points — watch a number, act before it is reached

| Watch | Act at | Work |
|---|---|---|
| `overrides` document count | Design the archive at **~4,000**; it must land before **~5,000** | Query cost and client cache size both grow with it. A watch item today — no action needed yet, but the design should not start at 4,900 |
| Migration percentage (`passwordStatus`) | **≥90%** | Track C5 — retire the surname default (closes `EXC-005`). Irreversible; also gated on Track E, unless the owner adopts the second route (`SECURITY_RELEASE_PLAN.md` → "C5 — the open decision", not adopted) |
| App Speed card, calendar tail | Material drift | A measured input, deliberately **not** a trigger for a build step — `DECISIONS.md` → "No build step" says what would reopen that, and `LATENCY.md` → Phase 3 holds the reading that would justify acting |

---

## Recurring reviews

| Cadence | Review | Where |
|---|---|---|
| **Guide reviews** — each month | Every `GUIDE_SOURCES.md` row whose `Next` month has come: re-read its source and move its `Next`. `guide-sources.test.mjs` names the rows due this month and next, and any overdue, in CI logs (a nudge, never a failure: a date must not break unrelated commits) | `GUIDE_SOURCES.md` |
| **Before 6 April** | Pay thresholds — income tax, NI, student loan, Scottish bands (Mar 2027), and the pay rates (Apr 2027) | `GUIDE_SOURCES.md` (`pay-*` rows) |
| **Each November** | **One-off bank holidays:** check gov.uk's list for an extra bank holiday announced for any year from `MIN_YEAR` to `MAX_YEAR` (a jubilee, a coronation). Add it to `SPECIAL_BANK_HOLIDAYS` (`roster-data.js`) and to that year's list in `roster-data.test.mjs`. Missed, the day is not marked on the Calendar, a payday that falls on it is not moved, and the pay fill does not route its hours. **Nov 2026: done on 11 Nov, nothing to add.** gov.uk's England and Wales feed (`https://www.gov.uk/bank-holidays.json`) runs 2019–2028 and matches `getBankHolidays()` exactly for 2024–2028, substitute days included. It does not list 2029–2030 yet, and no extra day has been announced for them; press reports of a campaign for an extra day in 2027 found no government decision. **Next: Nov 2027** | `roster-data.js` → `SPECIAL_BANK_HOLIDAYS` |
| **Each new leave workbook, and every January** | **Allowances from the sheet** (owner, 30 Nov 2026): a Dispatcher's days in lieu, a joiner's first year and any other allowance the sheet gives that differs from the app's now come in through **Operations → Annual Leave sheet**. Check the new copy there; each person whose allowance differs shows the sheet's figure against the app's, and confirming them sets it (Firestore `alAllowances`, read by every page). From 1 January a year with no stored figure reads the code's (22 for a Dispatcher) until that year's sheet is saved. **A person whose year holds a worked Boxing Day's day in lieu is not set**: whether the sheet's allowance already includes that day is unknown (AL_WORKBOOK.md §10 question 13), so ask the clerks. **Typing `lieuDays` or `proRatedAL` into the member table is only the fallback** for a page that cannot read the stored figures — leave a worked 26 December out of a hand-typed `lieuDays` (the app adds it itself); a substitute bank holiday (Mon 28 Dec 2026) stays in | Operations → Annual Leave sheet; `al-contract.js` header; `docs/AL_WORKBOOK.md` §9 |
| **Monthly, 1st** | Remove notices posted > 180 days ago | `/new-notice` → Monthly cleanup. **The day after a notice's `@removeAfter` date `npm test` fails, so nothing can be released until it is gone**; `npm run expiries` lists what is due |
| **Every 0.10 version** | Re-stamp the versioned docs (the list is `DOC_STAMPS` in `scripts/doc-stamps.mjs`) | Enforced by `sw-asset-check.test.mjs` and `githooks/pre-commit` |
| **Occasionally, and after any hosting/CSP/API-key change** | Deployment health check on the LIVE URLs in a fresh private window | CLAUDE.md → Deployment health check |
| **Quarterly** (next Feb 2027) | **The dependencies the update bot does not raise**, each for the reason `.github/dependabot.yml` gives. **Take the newest release that has been out for two weeks**, the bot's own cooldown (owner, 24 Nov 2026): a release that has to be withdrawn usually is, within days, so a newer one waits for the next round. The list: the Cloud Functions' (`npm outdated --prefix functions`, and `npm audit --omit=dev --prefix functions`; any change there needs an app version bump), the Firebase web SDK (move the root `firebase` package's exact pin — the one the rules tests and the type-checker use — and its lockfile, then `npm run generate:copies`, which writes `firebase-client.js`'s URLs, `FIREBASE_SDK_VERSION` in `service-worker.js` and every page's SDK preloads), the vendored DOMPurify (the `npm pack` recipe in `scripts/generate-sri.mjs`'s header; `dependency-pin-parity.test.mjs` pins its version and bytes), Mammoth (move `functions/package.json`'s exact pin and its lockfile, `npm run generate:copies` — which writes huddle.js's URL and the CSP — then `node scripts/generate-sri.mjs --apply`), `pdfjs-dist` (both manifests, exactly) and Playwright (it moves with the dev container's pre-installed browsers) | `.github/dependabot.yml`; KNOWN_LIMITATIONS → Development-tool advisories |

---

## After every new starter

Not dated, but repeatedly missed, and nothing tells you:

- **Work email.** Nothing prompts for it. It is a step in `/new-starter` (Operations → Account
  status → Set email), and the member can add it in Settings → Work Email, but if both are missed the
  account simply has no email on file **and nothing says so**. The Account status card's
  "No work email" line is the only place it shows.
- **`npm run generate:roster-members`** in the same commit as the roster-data change (every grade,
  Management included — the same file holds the login list and the role lists) — without it a new
  CEA, CES or Dispatcher's shifts are silently excluded from every roster PDF import, and a new
  manager gets no login. CI-locked, so this one does fail loudly.
- **Operations → Set up accounts** after deploy, or the account holds no claim.

If joiners ever become frequent enough that the email step is missed repeatedly, the fix is a count
chip on that card — not a return of the modal.
