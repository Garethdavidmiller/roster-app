# Pay calculator — reference

**This is the Pay Calculator's reference: the pay figures, the mechanics behind each card, the layout
and the state model.** It is opened when a task needs the detail. What an editor must not break — the
numbered invariants and the decisions that are not changed without the owner — is in
`.claude/rules/paycalc.md`, which loads automatically whenever a Pay Calculator file is opened; read
that first. **This file is the one home for the pay figures** (grade rates, London Allowance, pension
defaults, award dates): other documents link here rather than restating them. Unverified pay claims
are `VAL-PAY-*` rows in `VALIDATION_REGISTER.md` and are cited by ID, never re-argued.

## Current rates — the pay figures

Primarily **manual-entry**. Staff enter hours; the calculator computes tax, NI, pension and
take-home. **Grades supported: CEA and CES.** Dispatcher is not supported — its rates are not
confirmed.

**Hourly rate** (`GRADES` holds the current default; `AWARD_RATES` holds each tax year's settled
rate and the rate paid before that year's award):

| Grade | Before the 2025/26 award | 2025/26 (paid from the 24 Oct 2025 payslip) | 2026/27 (paid from the 28 Aug 2026 payslip) |
|-------|--------------------------|---------------------------------------------|---------------------------------------------|
| CEA | £20.06/hr | £20.74/hr | **£21.49/hr** |
| CES | not on record (VAL-PAY-004) | £21.81/hr | **£22.60/hr** |

Both grades: **140 contracted hours per period**.

**London Allowance** (per period, `TAX_YEARS`): £267.08 → **£276.16** from the 24 Oct 2025 payslip
→ **£286.10** from the 28 Aug 2026 payslip.

**Pension default** (`Smart RPS CR Scheme`, `PENSION_STEPS`, shared by both grades — the recorded
values are payslip-confirmed for CEA, and no CES payslip history is on record, so a CES payslip
starts at the CEA figure: a stand-in, kept rather than left blank because no figure would be further
out, and SAID beside the pension box on every payslip worked as a CES, which asks for the payslip's
own — VAL-PAY-007; `applyPensionOptOutUI`, `paycalc-settings.js`): **£151.86** from the
28 Aug 2026 payslip (the award payslip) · **£150.74 on the 31 Jul 2026 payslip**, printed as two lines,
£113.90 + £36.84 · £147.36 from 8 May 2026 · £154.77 from 29 Aug 2025 · £156.29 on the 1 Aug 2025
payslip (DERIVED from payslip totals, not read off a payslip — VAL-PAY-003; correct it from the real
line if ever read) · £160.78 up to the 4 Jul 2025 payslip. Every step from £154.77 on was re-read
from twelve payslips, 19 Dec 2025 to 23 Oct 2026, on 10 Nov 2026, and each matches.

**2026/27 is the 3.6% RMT award, payslip-confirmed on the 28 Aug 2026 payslip** (VAL-PAY-002).
**A pay award moves the PENSION too** — the contribution is a proportion of pensionable pay — **and
the step can begin INSIDE the payslip before the award payslip.** The 2026/27 rise reached the
pension one week into the 31 Jul 2026 period: that payslip prints £113.90 (21 days at the new
£151.86) and £36.84 (7 days at the old £147.36), and the calculator holds one figure per payslip,
so it carries their total. When the next award lands, read the `Smart RPS CR Scheme` lines off the
award payslip AND the one before it, and add the `PENSION_STEPS` steps (MAINTENANCE_CALENDAR.md
carries it as a checklist row).

**How the step is applied.** The award applies automatically from its payslip: the hourly rate comes
from `GRADES` (current default) + `AWARD_RATES['2026/27']` (the authoritative per-year settled rate,
consulted per grade by `settledRate`), and the mid-year step — periods paid before 28 Aug 2026 still on
£20.74/£21.81 and London £276.16 — is applied by `getRateForPeriod`/`getLondonAllowanceForPeriod`,
keyed on `TAX_YEARS['2026/27'].londonAllowFrom`. The **arrears** back to 1 Apr 2026 remain the
**opt-in** back-pay lump (`PAYCALC_BACKPAY.md` → Back pay), never auto-added to take-home.

### When the NEXT award is announced

Set `rateUnconfirmed: true` on its `TAX_YEARS` row (the rollover added it)
and add the announced figure to `PENDING_AWARD_PCT` under that year's label (`paycalc-backpay.js` —
empty while no award is pending). When its payslip lands: set the year's `AWARD_RATES.rate` (`GRADES.rate`
follows it), add the following year with `pre` = this rate, set the year's
`londonAllow`/`londonAllowPre`/`londonAllowFrom` on `TAX_YEARS`, drop `rateUnconfirmed`, and add the
`PENSION_STEPS` step from the award payslip.

**Before staff see the flagged year, finish the tests for the unconfirmed-award path**
(owner, 16 Dec 2026 — extras audit O2). The first test below is due
**by the March 2027 rollover**: a year with no award date is hedged too (`_lumpIsEstimate`).
Already pinned in `paycalc-backpay.test.mjs` against a year flagged for the case: the lump returned as an
estimate, the "Pay rise %" field and `#bpEstimateNote` shown, "Pay rise %" never overwriting a corrected
New box, `#bpOrderWarn` for a London pair typed the wrong way round, and `awardLumpNonPremium` refusing a
pair the wrong way round. Still to write, each killed by `scripts/mutate.mjs`:
- The result card's banner hedging the flagged year's lump ("Estimated … could land") through
  `calculate()` — the hedge is pinned only in the pure copy builder.
- `syncBackPayForViewedYear` re-seeding the "New came from the %" markers from restored boxes.
- `prefillBackPay` opening the flagged year's Old rate from `AWARD_RATES` (`pre`) before the settled-rate
  fallback — today the two agree, so deleting that line changes nothing a test can see.
- The paid-in caps (`bpPNum - 1`, `todaysPeriodNum()`) and `restoreBpState`'s paid-in safety net, which
  a decided award's `awardWindow` and derived paid-in make redundant today.
- **The premium for that year** (invariant 5 stands): `settledRate` falls back to the pre-award `GRADES`
  rate while the year is unconfirmed, so the hours estimate leaves out 7.69% of the premium arrears until
  the award is confirmed. Decide then whether the premium card needs a line saying the estimate uses the
  current rate.

### The tax year rollover

**2028/29 must be live before Sun 5 Mar 2028** (its first payslip's shifts start then;
MAINTENANCE_CALENDAR.md carries the date). By hand, all in `paycalc-calc.js`, and the test that
catches each miss:
1. **A `TAX_YEARS` row**: `first` = the last year's `last` + 1, `last` = `first` + 12, `hppPaidJan` the
   January after it ends, `londonAllow` the current figure, NO `rateUnconfirmed`, no award fields. The
   period selector follows it (`LAST_OFFSET` reads the last row). **Nothing fails if it is never
   added**: the calendar row is the reminder. A wrong `first`/`last` or `hppPaidJan`:
   `paycalc-hpp-schedule.test.mjs` (13 a year, no overlap, the first January after).
2. **The four threshold tables** (`TAX_BY_YEAR`, `NI_BY_YEAR`, `SL_BY_YEAR`, `SCOTTISH_TAX_BY_YEAR`),
   read from GOV.UK's employer tables, never copied forward: `paycalc-current-year.test.mjs` →
   "every configured tax year has an entry in all four tables"; and its `CURRENT` must move to the
   new year ("CURRENT is the newest tax year"), with the Scottish and loan literals re-read there. One not
   published yet: last year's, marked `standsIn`, which its row says.
3. **Not at the rollover:** `AWARD_RATES`, `GRADES`, `PENSION_STEPS` and `PENDING_AWARD_PCT` move with
   the AWARD (above); until then the year prices at the current settled rate. The legacy-migration
   year is a fixed label (`paycalc-migrations.js`), and a payslip outside the table reads as its
   NEAREST year (`getTaxYearForOffset`), so neither moves with the table.

## Members with `startDate`

For the joining period, `calcProRateFactor` scales contracted hours,
London Allowance and the pension default; all later periods use standard amounts automatically.
**HPP is NOT pro-rated by any factor, and must not be** (owner-confirmed Jul 2026; invariant 7): it
accrues on the extras actually done (overtime / RDW / Saturday / Sunday / BH / Boxing premiums), and
`_varPayForPeriod` has no pro-rate term. Do not re-introduce a joiner pro-rate factor into the HPP base.

## The Holiday Pay Premium — the amount source

**One figure per tax year (Release 1 of the evolution plan; owner's call 11, 19 Dec 2026).** A year's premium is
worked out in ONE place, `hppFigureFor(ty)` (`paycalc-hpp.js`), from STORAGE only — that year's saved payslips, its
saved choice (`hppModeKey(ty)`; never chosen: `premiumSource`), its typed figure, its confirmed figure and its own Year to
Date pair — never from the radio or `#ytdPay` on screen. A confirmed figure wins; otherwise the chosen source's
(`'hours'`; `'ytd'`, a rough figure from Taxable Pay; `'exact'`, typed); otherwise none. ONE writer,
`keepYearFigure`, stores the clean figure in `hppEstKey(ty)` (deleted at £0; never a partial or unread one) for the
LEAD year and the viewed year on every `calculate()`, before the payslip is priced. The January add is unchanged: it
reads the stored figure through `readPayslipHpp`, and the opt-in tick still gates it. So a stored 2025/26 figure
that differs from what that year's own payslips and choice give moves once; a typed or confirmed figure never does.

**The card leads with the premium paid next** (`hppLeadYear`, its rule `hppLeadTaxYear` in the schedule module): the
year whose premium the first January payslip on or after the payslip on screen carries, held to the end of
the tax year that January is in, and passed on for a year the member cannot see or had no payslip
in. Its block is in four parts (`paycalc-hpp-card.js`; part 4, `paycalc-hpp-confirm.js`), and the year after sits
behind a disclosure with its own radios and typed box — ONE YEAR PER BLOCK: each control writes its block's year
(`hppBlockYear`). The payslips source's act is the one fill entry, `runFillForYear` (`paycalc-year-card.js`), for
the block's year. The confirmed figure is typed into the lead year (`commitHppActual`), and the estimate stays
beside it with the difference in words.
- **'ytd' reads the year's own Taxable Pay (`ytdPayKey`, checked)** and `hppFromYtdTaxable` (pure, unit-tested) takes
  7.69% of what is left after `_expectedNonPremiumYtd(ty)` subtracts expected basic + London − pension
  over the covered periods (to the `ytdSrcKey` source, else the last PAID payslip) and the lumps the
  app knows exactly (`knownYtdLumps`: peer-training pay, a POSITIVE "Any other payslip adjustment" — a
  negative one stays in (owner, 16 Dec 2026) — last year's premium, and the back-pay lump's
  basic and London arrears via `awardLumpNonPremium` — its premium share stays in). **What it cannot split is SAID on the card, never guessed**: a year whose old
  rate is not on record (CES 2025/26 — "may include back pay", owner, 10 Nov 2026), a premium no tax year on record claims
  (16 Jan 2026 carries 2024/25's — "may be a little high"), and a year ON record with no premium stored
  (2025/26's, paid 15 Jan 2027). **The lead block asks
  for it** (`#hppBeforeIn`), stores it under its own year and takes it out. Why: the
  comments of `knownYtdLumps` and `_premiumInside`. The line says what it covers ("up to your …
  payslip"), and that an ended year may be low.
  **`_expectedNonPremiumYtd` pro-rates ALL non-premium components by `getProRateFactor(p)`** —
  London and pension as well as basic, mirroring `calculate()` (why: the comment in its loop). Locked
  by a joiner ytd-mode e2e in `e2e/paycalc-notices.spec.js`. Deliberately labelled **rough** (hours mode is
  more accurate). Editing the Year to Date card re-runs `calculate()` → `calcHPP`, so HPP follows it.
- **The 2025/26 premium, paid in January 2027, has no hours here** — the calculator did not exist that year, and a
  calendar fill holds little of its overtime. So an ended year with nothing entered starts on 'ytd' (`premiumSource`), a
  fill with no overtime or Rest Day Working in it says the figure will be low if there was any, and the Pay page's notice
  (`hpp_2526`, to 15 Jan 2027) asks for that year's one figure until `premiumStillToEstimate` says 'done'.
- **Each amount-source radio shows its CURRENT £** ("≈" marks the two estimates, the member's own figure shows
  plain, a source with nothing shows nothing). Every source is worked out in every mode by `hppFigureFor`; only the
  chosen one is stored.
- **Empty paydays are NAMED:** the HPP partial hint, the year-so-far block and the back-pay compute
  notice each list the PAID payslips still missing hours (`fdList` in `paycalc-format.js` — capped at
  4 + "and N more", pure and tested; a future payslip is never "missing").
- **Pre-employment payslips are EXCLUDED:** the HPP window (`_hoursEstimate`) and the back-pay
  `missing` list (`accrueAwardWindow`) both skip a period ENTIRELY before a mid-year joiner's start via
  `getProRateFactor(p) === 0` (0 only for a fully pre-start period; 1 for `noProRate` secondment
  returns and for members with no `startDate`). The £ is unchanged; only the count and the list.
  Locked by the joiner e2e in `e2e/paycalc-notices.spec.js`. HPP's all-paid-entered state says "You're up to
  date"; back-pay's wording notes those payslips accrued basic-rate arrears only.
- **The HPP basis splits paid vs upcoming:** "N paid and M upcoming payslips entered" (`paidCount`
  in `_hoursEstimate`), matching the Year to Date card's "N of N paid" frame.
- **The prior-year confirm input is GATED:** `#priorHppActualInput` is hidden and disabled until the January
  payslip carrying the premium can be in hand (`payslipMayBeInHand`), one line saying when in its place
  (`#hppArrivesWhen`) — EXCEPT when anything is stored, which always keeps it enabled
  (a wrong figure must never be locked in). Its placeholder is an example figure ("e.g. 1,500.00"),
  never the zero-like "0.00".

## Not in the pension scheme — a TIMELINE, not a flag

A member who has opted out of or withdrawn
from the RPS ticks `#pensionOptOutCheck` in Settings **and names the first payslip with no
deduction** (`#pensionOptOutFrom`, the same shape as the student-loan cutover below it).
`SK.pensionTimeline` holds the changes; `paycalc-pension.js` holds the rules;
`getPensionDefault(pObj)` returns 0 only from the payslip named onwards. That single function is the
whole mechanism — the field default and `calculate()`'s fallback (via `periodDefaultPension`), the
HPP non-premium estimate and the year summary all route through it. **Why it is dated** (an undated
flag zeroed every historic payslip's default — £160.78 → £0.00 on a 2025/26 payslip) **and why a
timeline rather than one date** (auto-enrolment re-enrols opted-out staff about every three years):
invariant 12, and the header of `paycalc-pension.js`, which holds the rules. Inside a spell the
pension box is locked at £0.00, and a figure the member typed on that payslip stays dormant behind
it: every save keeps it as stored (`readFormData`'s `savedPension`, and Save settings), so
correcting the date brings it back.

## Grades — who is priced, and at which grade

**A grade this app has no confirmed rates for REFUSES.** `gradeForRole(role)` returns null for
anything but CEA/CES. A member who held neither on any day of the payslips the page shows, or today
(`payCalculatorPrices`, `pay-audience.js`), is shown a card naming the gap instead of the calculator
(invariant 13 — by the role AT THE TIME). A CES promoted into management keeps the CES payslips; for
each payslip with a day under the new role the result card says why and names the nearest payslip it can estimate
(`unpricedLineFor`), the year so far leaves it out and says so, the premium estimate skips it, the
rough Year to Date premium refuses a figure covering it, and back pay refuses an award whose months
were all under it (`awardGrade` → null). A grade chosen by hand does not price such a day either. The
Calendar's notices ask the same function over TODAY alone, and Settings' Pay Calculator Data card asks it
over the page's own payslips (`payslipsShownTo`, paycalc-periods.js). **The page policy decides first**: an Other Staff login,
which `PAGE_POLICIES.paycalc` refuses, is never priced — even with an earlier priced grade in
`roleHistory` (24 Nov 2026). **Do not invent Dispatcher values** — the rates and contractual terms are not on record. **A session name the roster does not hold refuses
the same way**: a leaver or a renamed member keeps a valid local session, and pricing them would fall
back to CEA rates in the bare shared `myb_pc_` namespace.

**Each payslip is priced at the grade held on its days** (owner, 13 Nov 2026; invariant 17). The
Grade setting is **From the roster** by default (`gradeDays` → `rolesInRange`), and a payslip across a
promotion is priced by days — paid 18 Dec 2026, 7 days as a CEA and 21 as a CES is (7 × £21.49 + 21 ×
£22.60) / 28 = £22.3225 an hour, which `#rateStepNote` explains in one line. Why by days, why premium
hours are an estimate on the same weighting, and the setting's shape: the header of
`paycalc-grade.js`. VALIDATION_REGISTER.md holds the check against the real 18 Dec payslip.
- **A grade chosen by hand** (CEA or CES, for acting up or a roster row not yet corrected) covers WHOLE
  payslips from the one `#gradeFrom` names (`SK.gradeFrom`); earlier ones follow the roster. A FIRST
  choice starts from the payslip on screen, as the pension tick's date does (`saveGradeSetting`).
- **A roster grade that differs from a CHOSEN one is ASKED about, never applied** (owner, 10 Nov
  2026): one line at the top (`gradeToOffer` / `renderGradePrompt`), for the payslip on screen
  when asked (`askedPayslip`), quiet while the chosen grade is any grade held on its days. "Keep" is
  remembered in `SK.gradeKept`; "Use" sets the Grade box to **From the roster** through its own change
  handler, so everything a grade touches re-prices as for a hand-picked one (`gradeToOffer`'s doc
  comment says when nothing is asked).
- **A device's grade saved before grades had dates is converted ONCE** (`settingFromLegacy`, in
  `loadSettings`): one the roster itself gives the member hands over to the roster, dates and all; one
  they KEPT over the roster's, or one the roster never gives them, stays theirs from the first payslip
  they can see. Until then it reads as covering every payslip — exactly what it did.
- **Settings says what the roster says** (`#gradeRosterLine`: "The roster lists you as CEA until
  21 November 2026, then CES from 22 November 2026."), and **a change of grade on the roster is said once**
  (`#gradeNote`, `SK.gradeNote` keyed by the change's first day): each payslip is priced at the grade
  held while it was worked, so there is nothing for the member to change.
- **Back pay is priced at the grade of the months the award covers** (`awardGrade`), never the
  payslip on screen's: a member promoted after an award was paid is owed it at the grade they earned it
  under. The Holiday Pay Premium prices each payslip at its own grade's settled rate (`settledRateFor`).

**The card's words are written for its reader** (owner, 7 Nov 2026): a Dispatcher is told their pay
is not covered *yet* — never a date; a manager is told who it is for, with nothing promised. Each
version, and the page's **sign-in card** (login-overlay.js → `about`), is argued in the header of `paycalc-role-card.js`. **The two are one door**: the refusal wears the sign-in card's panel (`.role-card`, `shared-login.css`, joins the
shared do-this-first recipe), its "What it does" box and its "← Back to calendar", centred over the page on
desktop rather than parked in the work columns — `e2e/paycalc-grades.spec.js` pins the width and the centring.

`saveSettings` stores no member-level pension: each payslip keeps its own figure through the form
round trip, and a payslip with none takes its period default (`periodDefaultPension`, pro-rated on a
joining period).

## The roster-assist hint bar

The **roster-assist hint bar** pre-fills Sat/Sun/BH/Boxing Day/RDW hours from the base roster +
Firestore overrides. Standard weekday hours are not pre-filled. Pre-filled fields turn gold.
- **Viewing never persists:** the background fetch's auto-apply is DISPLAY-ONLY — the suggestion shows
  gold and feeds the live estimate (`_applyRosterSuggestion` + `calculate()`, no `autosave()`), but is
  NOT written to the period blob, nor to its calendar snapshot (invariant 11 — a snapshot written on a
  look was pay data on a new phone; the next save records the gold pairs it saved,
  `recordCalendarFigures`). Persistence needs an explicit action: typing anything
  into the period (autosave picks up the gold values too — implicit acceptance) or the "Fill from
  calendar" buttons — or merely VIEWING a period would mark it "entered" for HPP, year-so-far and
  back-pay counts.
- **Only the server's answer is "recorded changes loaded":** offline, the persistent cache answers
  instead of throwing, so `fetchOverridesForPeriod` returns `'cached'`, treated as `base-only` (⚠
  badge). On any answer but `'loaded'` the refresh and the single Fill fill BLANK rows only: nothing
  is replaced or cleared (`_rowsToKeep`). The year fill names the period unreached; a fetch gets 15s.
- **A gold figure the calendar no longer gives is taken off, on COMPLETE data only** (20 Nov 2026,
  `_calendarOwns`, `paycalc-roster-hint.js`): when a record moves box (the Saturday and bank holiday
  rules, under Premium days below), a payslip filled before keeps the old box's gold figure while the new box fills — the
  same hours twice. A pair the calendar filled and nobody touched (every filled box gold) is cleared
  when the calendar's answer for it is now nothing, in any category and on the background refresh too
  (display-only there, like the fill). A hand-typed figure is never gold, so `CLEARABLE_CATS` still
  guards it. `e2e/paycalc-calendar-fill.spec.js` → "a calendar figure that moves box".
- **The single Fill re-checks that the payslip on screen is still the one it fetched for** before
  writing (the comment after its await in `paycalc-roster-hint.js`).
- **A payslip with no special-rate hours is entered when it says so** (18 Nov 2026). Every hours box is
  a special rate and basic pay needs nothing typed, so such a payslip saved only zeros, which read as
  empty — a Monday-to-Friday line stayed "Not entered yet" all year. `noSpecialHours` in the period
  blob counts as entered (`isDataEmpty`), set by the Hours card's "No special-rate hours on this
  payslip" tick or by "Fill these from your calendar" on the calendar's COMPLETE answer (`'loaded'`
  only, never cached, base-only or timed out — `paycalc-fill-year.js`). **Hours supersede it**: it is
  stored only beside none (`readFormData`), and the tick hides and clears while any special-rate hours
  are on screen, typed or gold (`syncNoSpecialTick`, `paycalc-form-data.js`).

## Paydays, cut-offs and the roster-assist

Binds this page and the Calendar's 💷 / ✂️ markers.

| Component | Location |
|-----------|----------|
| `getPaydaysAndCutoffs(year)` | `roster-data.js` |
| `isPayday(date)` / `isCutoffDate(date)` | `roster-data.js` |
| 💷 / ✂️ calendar markers | `calendar-renderer.js` — `.payday` / `.cutoff` CSS classes |
| `getRosterSuggestion(p, member)` | `paycalc-roster-suggestions.js` — counts Sat/Sun/BH/Boxing Day/RDW, and **never infers an ambiguous category** (swap shifts, rest-day weekday overrides) — a permanent policy, invariant 11, with its Saturday and bank holiday exceptions |
| `getEffectiveContr(p)` | `paycalc-settings.js` — contracted hours, pro-rated if member has `startDate` in the period |
| Reference guide | `paycalc-guide.html` |

## Payroll rules — the detail

The rules themselves, one line each, are `.claude/rules/paycalc.md` → "Payroll rules"; do not change
one without confirmation. This is how each works.

### Statutory deductions — HMRC methods, corrected against real payslips
- **Student/Postgraduate Loan rounding (`computeSL`):** subtract the pay-period threshold (annual ÷ 13,
  floored to the nearest **penny**) from earnings, apply the recovery rate to the **full excess (pence
  included)**, then floor the **deduction** to a whole pound — the deduction is the ONLY figure rounded
  to £. **Do NOT floor the excess to a whole pound before the rate**: it produced £213 on the reference
  P2 payslip where the correct figure is £214. Locked by the `PAYSLIP_ACTUALS.sl` regression in
  `paycalc-calc.test.mjs`.
- **National Insurance is rounded to whole pennies, band by band** (reg 12(1)(b): a halfpenny or less
  is disregarded, read off the third decimal place — 5 or less rounds down, 6 or more rounds up). Each
  band is rounded, then the bands are added. **Income tax is rounded DOWN to the penny** (HMRC's
  tax-table routines). The take-home is the summary's rows subtracted as shown (`takeHomePay`), so the
  rows always add up. The rules and their sources are in `paycalc-calc.js`, beside `takeHomePay`.
- **Plan 5** is NOT repayable in 2025/26 (repayments begin 6 Apr 2026) — absent from
  `SL_BY_YEAR['2025/26']`, so `computeSL` returns 0 there and the UI disables it for that year.
- **One undergraduate plan + a Postgraduate Loan can apply together** — the UI is a plan `<select>`
  (None/1/2/4/5) plus a separate Postgraduate Loan yes/no; `pricePayslip` sums
  `computeSL(plan) + computeSL('postgrad')`. HMRC deducts both independently.
- **Scottish flat-rate codes:** `SD0`→intermediate 21% (`bands[2]`), `SD1`→higher 42% (`bands[3]`),
  `SD2`→advanced 45% (`bands[4]`), `SD3`→top 48% (`bands[5]`). rUK has no D2/D3.
- **A week 1 / month 1 code is read however a payslip prints it** (15 Nov 2026). `readTaxCode`
  (`paycalc-calc.js`) is the ONE reader of a tax code — `computeTax` prices with it and the Year to Date
  rules in `paycalc-periods.js` ask it — and it takes HMRC's W1, M1 or X and a payslip's Wk1, Mth1,
  "Week 1/Month 1", a slash or brackets. "NC" is not HMRC's marker and is not
  guessed at: it stays unrecognised. The Tax Code box's hint asks for the marker and says what it means.
- **Year to Date figures must FIT the code, or they are not used** (owner, 15 Nov 2026; invariant 18).
  `computeTax` checks first that the Tax Paid is what the code takes on the Taxable Pay by the payslip
  the figures came from (period N − 1) — real payslips land within 25p; more than **£2** over
  (`YTD_FIT_TOLERANCE`) means a payroll taxing each payslip ON ITS OWN (a week 1 / month 1 basis a
  payslip may print as nothing more than "1257L"), a code changed since, or a mistyped figure; more
  than £2 UNDER (owner, 21 Nov 2026) means a code in Your Settings with less tax-free pay than the
  payslip's, figures filed against the wrong payslip, or a code lowered since. The
  payslip is then priced on its own (the standard method) and `ytdMisfit: { expected, paid }` goes to the summary, whose Income Tax line names
  both figures and says a code that has just changed may bring some back; the Year to Date card says
  "they don't fit your tax code", its chip reads "not in use", and the take-home's line does not ask
  for the same figures again.
  - **Why it exists, why both directions, why K codes only over, and why period 1 is not compared:**
    invariant 18 and the comment at the check in `computeTax`. With figures that fit, the cumulative
    method alone produces an over-collection only on a payslip paying less than its share of the
    allowance, where the standard method takes nil too.
  - **The costs, accepted by the owner:** a member who types a code raised since the payslip the
    figures came from gets the standard figure, with the line saying payroll may give some back,
    rather than the refund itself; and one whose code was LOWERED since gets the standard figure with
    the line saying payroll may take more (21 Nov 2026), rather than the collection itself.
  - **A flat-rate code (BR, D0, D1, the Scottish flat rates) can never be moved by figures that fit**,
    so the take-home's line never asks for them there (`ytdUpdateFrom`), as for NT.
- **An over-collected cumulative year that FITS its code is REPORTED, never netted.** Real cumulative
  PAYE refunds it — with figures that fit, a short-paid payslip. `computeTax` keeps the deduction at £0
  and returns the over-collection as `refund`; the summary's Income Tax row says a refund of about £X
  may be due and is not in the estimate. It is not netted into take-home because a single mistyped
  Year to Date figure would then invent money.
- **50% overriding limit (`computeTax`, PAYE reg 23) — K CODES ONLY:** the tax deducted in a period can
  never exceed 50% of the period's taxable pay, on both the cumulative and non-cumulative paths. For
  every other code the cumulative path is bounded by what the period's pay leaves after National
  Insurance and student loans — the deductions together never exceed what is paid, and the Income Tax
  row says to check Year to Date figures that ask for more (`payLimited`).
- **Cumulative PAYE needs BOTH Year to Date figures, and `0` is a figure** (`computeTax`'s
  `ytdPay != null && ytdTax != null`). `calculate()` reads the two boxes independently, so "Taxable Pay
  typed, Tax Paid still blank" is an ordinary mid-typing state; weakening the `&&` runs the recalc
  against a £0 tax-collected position and charges the whole year in one period, bounded only by the
  period's pay (by the 50% limit for a K code) — measured on the 13 Feb 2026 fixture payslip at more
  than twice the true deduction. Pinned by `paycalc-calc.test.mjs` → "a half-filled Year to Date pair never
  engages the cumulative method", both directions plus the typed-£0 control.
### Deductions STOP from a specific payslip

- **Deductions STOP from a specific payslip:** earlier payslips keep theirs, so they still reconcile
  (setting the plan to None would wrongly strip them too). The `#slPaidOffFrom` select in Settings
  (visible only when a loan is active) records the **first payslip with no deduction** (p.num,
  member-level `SK.slPaidOff` — once-ever, NOT per tax year); `takeHomeInputs` (`paycalc-calc.js`,
  rule 4) zeroes BOTH loan legs for `p.num >=` it — the select's choice when it holds one (a chosen
  "No — still deducted" included, even when saving it was refused), else the stored stop — the
  summary row reads "Student Loan — not deducted from your ⟨date⟩ payslip
  onwards", and the cutover outranks the per-period `slSkip`. It applies to both loans together.

  **The wording is the OBSERVABLE fact, never "repaid in full".** Being moved to DIRECT DEBIT for the
  final chunk is the Student Loans Company's normal endgame, so "stopped being deducted but NOT
  repaid" is a common end state, and a "repaid in full" label would assert something untrue on the
  control such a member reaches for first. The label is "Student loan stopped being deducted?".

  **THE MODEL IS TIMELESS; THE FACT IS TIME-VARYING.** The plan (`SK.sl`/`SK.pgLoan`) is
  MEMBER-LEVEL, so selecting it prices a deduction into *every* payslip that has hours — including
  earlier tax years. That makes "I turned the loan on this month and it changed my past payslips" the
  expected behaviour rather than a bug. The escape hatches are the one-way cutover above, and the
  **per-period `slSkip`** ("Student loan was not deducted on this payslip", under Hours → Unusual
  deductions or corrections), which is the truth-bearing field and is honoured by `calculate()` AND
  `computeYearSoFar`.

  **That a plan applies to every payslip is said where it applies** (review, 15 Nov 2026): in the
  Settings block shown only once a loan is chosen (`#slEveryPayslip`, the condition that also puts
  this tick under Hours), naming the tick by its label, and in the ? panel's Student loan tip — not
  under the plan box, which every first visit reads. `paycalc-copy-parity.test.mjs` holds the words
  to the page's own labels; `e2e/paycalc-entries.spec.js` → "the loan's every-payslip line shows only once a
  loan is chosen" holds the showing.

  **A resumption (ON → OFF → ON) is expressible, but only per payslip.** `slPaidOff` is monotonic, so it
  CANNOT model a gap — using it would zero the resumed payslips too. Tick `slSkip` on each payslip in
  the gap instead. **A range/bulk editor was considered and REJECTED (owner, Jul 2026):** the capability
  already exists in tested code, a gated one-person control would be a permanently unexercised branch,
  and the tedium is a one-time cost to the one member who understands it versus a permanent control
  for everyone who does not. Do not add one without a second member hitting this.

### Premium days, absence and Other days

**Chiltern Saturday payroll:** rostered Saturday → `sat` (1.25×); a Saturday off worked as RDW → `rdw`
bucket — staff use the RDW field, not the Saturday field (confirmed by Gareth May 2026). **The RECORD's
type decides which, never the base roster alone** (owner, 19 Nov 2026): on a rest-day Saturday a record
of type `rdw` (Admin's RDW pill, the roster's RDW marker) is RDW, and a plain `shift` is a working day
MOVED there — a weekday swapped for the Saturday — and pays as a rostered Saturday inside the
contracted hours. Pricing every shift on a Saturday off as RDW put a swapped day on top of the
contracted hours, about a day's basic pay too high. Tests assert both. **A rest-day BANK HOLIDAY
follows the same rule** (owner, 20 Nov 2026): a plain `shift` there is "Bank Holiday Rostered 1.25",
inside the contracted hours; an `rdw` record is "Bank Holiday Overtime 1.25", on top.

**Chiltern Sunday-on-BH: Sunday wins (1.5×)** — the `dow === 0` check is before `isBH` in the
suggestion engine. Confirmed by Gareth May 2026.

**Boxing Day (26 Dec) is always 3× — even on a weekend.** The 3× rate attaches to the literal
26 December, whatever weekday it falls on; it is *not* moved to the substitute bank holiday. In the
suggestion engine the `isBoxing` (26 Dec) check runs **before** both the Sunday (`dow === 0` → 1.5×)
and Saturday (`dow === 6` → 1.25×) branches, so a worked 26 Dec always lands in the `box` bucket. The
substitute bank holiday (e.g. Mon 28 Dec 2026) is a normal BH → `Bank Holiday Rostered 1.25`, not
Boxing Day. Confirmed by Gareth Jul 2026. Tests assert both the Saturday (2026-12-26) and Sunday
(2027-12-26) cases in `paycalc-roster-suggestions.test.mjs`.

**BH + `rdw` override is additive, not replacement** — an `rdw` override on a worked BH day adds hours
to `bhOt`; base hours stay in `bh`. Do not change to "override replaces base" without specific
confirmation.

**Absence is FULL PAY and pays as the day underneath (owner, Jul 2026).** A `sick` override (incl.
the roster codes **HA** = hospital appointment, **OD** = paid absence / long-term sick marking,
**SC** = sick on a day booked to work, **ML** = maternity leave and **CL** = compassionate leave — all
normalised to `SICK` at upload; **SN** is sick on a day NOT booked to work and normalises to `RD`, not
`SICK`) resolves to the BASE shift in the suggestion engine: a rostered Saturday/BH keeps its premium
at base hours; a weekday contributes nothing extra (basic pay covers it); a base REST day contributes
NOTHING — the overpay guard for blanket Mon–Fri "OD" weeks marked on long-term sick members (the
upload also normalises absence-on-rest-day to RD so it is never even written, and a re-upload
REMOVE_IMPORTs stale ones). Absence can never land on a Sunday. **AL is deliberately NOT
full-pay-resolved** — it still suppresses the day; leave pay is payroll's own mechanism. **Pay follows
what the Calendar shows** (owner, 16 Dec 2026): a record the Calendar does not draw — legacy leave or an
Other day on a Sunday, an Other day or a Spare on 25/26 December — is priced as the day underneath, by
the Calendar's own rule (`isOverrideDisplaySuppressed`), so a rostered Sunday under old leave pays as the
worked Sunday it is drawn as. Tests assert all of this in `paycalc-roster-suggestions.test.mjs`.

**Training / Induction / Assessment / Team Day pays as the day underneath (OTHER_DAYS.md, confirmed
by Gareth Jul 2026).** An `other` override is the ONLY override that falls back to the base instead
of replacing it — resolved solely via `resolveOtherPay` in `other-day.js` (never inline the
mapping): weekday → contracted basic (nothing suggested); rostered Sat/BH/Boxing → that day's premium
bucket at base hours; actual times on a rostered day → base-cap + excess→Overtime (BH over-run →
`bhOt`, matching "Bank Holiday Overtime 1.25"); **`TRG RDW` (training rest-day) → RDW bucket, 8h
default** (`OTHER_RDW_DEFAULT_MINS`) that the member adjusts — an RDW day is all-RDW, never split into
overtime — and the minutes ROUTE BY DAY exactly like a plain rdw override: **a bank holiday → `bhOt`,
anything else → `rdw`**; a rest-day base without the RDW flag still resolves
to rdw (belt and braces — as-base would pay £0). A member is **never paid less than their rostered
shift** even if training runs short. **Sundays, Christmas Day and Boxing Day can never be training days**
(confirmed by Gareth: Boxing Day Jul 2026, Christmas Day 21 Nov 2026), so a legacy Other day on any of
them is priced as the day underneath — what the Calendar draws there — and earns no Boxing Day day in
lieu (owner, 25 Nov 2026). Tests assert all of this in `paycalc-roster-suggestions.test.mjs`.

**A Training day from the PATTERN has no times, and on a bank holiday it is the 7-hour day (owner,
7 Nov 2026).** Fixed pattern 3 is a bare `TRG` Monday to Friday — a trainee's weeks — and the engine
prices only a timed day, so a bank holiday inside those weeks would suggest no "Bank Holiday Rostered"
hours where the 09:00–16:00 line it stands for suggests 7. It suggests 7 (`BARE_TRAINING_DAY_MINS`),
flagged in `defaulted7h` so the hint row says "Includes a 7h estimate — check" — invariant 1: a
default is never dressed as a record. Absence, or an untimed Other day recorded on top, pays as the
day underneath and gets the same. A weekday needs nothing (contracted basic pay), and no pattern has a
bare Training Saturday; one there would still suggest nothing, so add it here first if one is ever
wanted.

## Back pay and the mid-year rate step

In `PAYCALC_BACKPAY.md`: the back-pay card (Back pay · THE FIRST PERIOD IS A FRACTION · One award per
tax year), The mid-year rate step in the main calculator, and The back-pay assembly — three rules. The
figures they use stay here, in Current rates.

## New-starter visibility clamp

A member who **only started this tax year** should not see earlier tax years in the calculator —
"from this year onwards". `computeEarliestVisiblePNum(member)` in `paycalc-periods.js` returns the first
period of the member's **join tax year**; `setEarliestVisiblePeriod(getLoggedMember())` is called once
at init (before the tabs + period select are built), and `visiblePeriods()` / `isTaxYearVisible()` gate
the period `<select>`, the back-pay paid-in select, prev/next navigation, and the tax-year tabs.
**Tax-year granularity** (whole prior years are hidden, not individual pre-start periods). **Excluded
from the clamp:** members with no `startDate` (long-serving) and **`noProRate` secondment returns**
(full-year pay — they *were* employed in the prior year). `paycalc-periods.js` cannot import
`getLoggedMember` (circular), so the coordinator passes the member in. Covered by
`paycalc-periods.test.mjs`.

## Layout decisions

**`paycalc.html` desktop grid on `<main>`, not `.app`** — CSS grid applies to direct children only, so
declare it on `main { display: grid }`. `.app` only holds max-width.

**Desktop workspace layout (owner-approved "fill column 3")** — at ≥1024px paycalc is a
**three-column** grid whose workspace is **ONE grid row** holding two wrappers: `.pc-work` spans the
two wide work columns (`grid-column: 1 / 3`, ~650px so forms wrap far less — the real scroll-reduction
lever) and `.pc-side` is the **col-3 sidebar** stacking the **result card, the standalone year-so-far
card and the occasional cards**. Putting ONLY the result in col 3 leaves the rest of that column a
full-height navy void. The CSS half of each rule below is commented in `paycalc-layouts.css` (the ≥1024px
block) and `paycalc.html` (above `.pc-work`).
- **`.pc-work`** wraps `[setupBanner, gradePrompt, gradeNote, privacyNoteTop, settingsCard,
  period-controls, hoursCard]` — **the notes that head the page are its first children**, so a hidden note takes no gap and a shown one is as wide as the cards beneath it. With both
  wrappers sharing one grid row, **neither column's height can inflate the other's internal spacing**
  — the shorter column simply ends. (A sidebar that SPANS the left items' rows opens a navy void
  mid-page.) On desktop it is a flex column ordered period band, Hours, then Settings — and the order
  is IN THE DOM there (`wireSettingsCard`, paycalc-settings.js), because CSS `order` moves the paint
  and not the Tab order. The `order` rules stay, agreeing with the DOM, for the paint before that
  script runs.
- **`.pc-side`** (in `paycalc.html`) wraps `[result-card, ytdYearSoFar, payslipCard, hppCard,
  backPayCard, decimalConverterCard, payTransferCard]`. Below 1024px neither wrapper moves anything
  (`.pc-side` is `display: contents`, `.pc-work` a plain block — paycalc.css says why), so on
  **mobile** the cards stack in DOM order (the notes → Settings → period → Hours → Result →
  year-so-far → Year to Date → the four occasional cards). At ≥1024px each becomes
  `display: flex; flex-direction: column; gap: 16px`.
- **The result is NOT `position: sticky`.** The `#stickyTotal` fixed bottom bar keeps the take-home £
  visible while scrolling, and no sticky card shares a column.
- **Margin resets:** `.pc-work > *` / `.pc-side > * { margin-bottom: 0 }` — the flex `gap` owns the
  spacing; a `main > *` reset silently LOSES to class-carrying items.
- **Residual void:** a modest gap remains at the **bottom-right** (below the last occasional card) —
  deliberately the least prominent spot; all-expanded flips it to a bottom-**left** gap (rare) — never
  mid-page. Verify layout changes with a **rendered screenshot** (Playwright at 1366/1440), not just
  the geometry e2e.

**Sticky take-home bar (`#stickyTotal`)** — "Estimated · 18 Dec payslip · £3,003.16 ›", its name the same words
(`headlineLabels`). A fixed bottom bar on **all widths** (desktop capped to
`--content-max-width`, centred, rounded top corners, an `--on-navy-hairline` edge, and its label
beside the £ rather than 760px from it). `html { scroll-padding-bottom }` keeps a control reached with
Tab clear of it, and its own focus ring is the light token. It shows when the £ figure is off screen —
an `IntersectionObserver` on `#netDisplay` decides, except with a phone's keyboard up, when the VISUAL
viewport does: `stickyBarShows` in `paycalc-sticky-total.js`, which also scrolls the field being typed
in clear of the bar once per focus (`scrollToClearBar`); its header lists the iOS guards. `body.sticky-active` adds bottom
padding. The bar is the **sole** keep-the-£-visible mechanism on every width.

**Desktop card placement** — explicit grid-row placement (mobile DOM order is untouched — every rule
lives inside `@media (min-width:1024px)`): row 1 `.pc-work` (cols 1–2, the notes at its head — the
privacy note is FIRST-VISIT ONLY; the same line leads the `.disclaimer` note at the foot of the page on
every visit) and `.pc-side` (col 3), so the take-home is level with whatever heads the work column ·
`.guide-footer-link` row 2 · `.disclaimer` row 3 · the refusal card alone in row 1 across all three
columns, when everything else is hidden. **Never give a note a grid row of its own again**: an
empty row still takes its row-gap, and an unplaced one is auto-placed into a single column. `e2e/paycalc-layout.spec.js` pins "a
hidden setup banner or privacy note leaves no gap behind it", and `e2e/paycalc-grades.spec.js` "the grade note spans the work
columns". `align-self:start` on the work cards and the
sidebar, so an expanding accordion never stretches its neighbour. The occasional cards stack in the
col-3 sidebar — never 2-up in the work columns, which re-creates voids whenever a tall expanded card
sits beside a short one.

## State management

**"Entries saved" means storage holds what is on screen** (Nov 2026). The autosave reads every write
back (`lsSetVerified`) before the status says so; a write that does not land keeps the typed figures on
screen under "⚠ Not saved — try again", and the next edit tries again. A Clear checks its delete
(`lsDelVerified`); a refused one puts the stored figures back and says it could not clear.

**Two tabs on one payslip merge, they do not overwrite** (`planPeriodSave`, `paycalc-period-merge.js`,
whose header holds the rule). The coordinator keeps the stored version its form was opened from; a save
takes another tab's figures for the rows this tab did not change, and asks — in the app's own dialog —
about a row both changed differently, or a payslip cleared elsewhere. The `storage` event only brings a
quiet tab up to date early; every save checks storage itself. A release's reload and a notification
tap wait only while "⚠ Not saved" or a merge question is up (`_payBusy`; owner, 16 Dec 2026).

**An hours box that cannot be read ("7h30") prices nothing**, and says so (`hoursTextReads`).

**The two-tap "Clear all entries"** — `createClearConfirm` in `paycalc-clear-confirm.js` (25 Nov 2026)
holds the arm, which has no time limit and ends when it is answered or left (`whenLeft`, two-tap.js); a confirming tap within 500 ms of arming (`TWO_TAP_MIN_MS`, two-tap.js's, read on `performance.now()`)
is the same gesture and is ignored. The coordinator calls its `reset` on a change of payslip and when
the tab is hidden; the module's header numbers the rules, `paycalc-clear-confirm.test.mjs` holds them.

**`CONDITIONAL_ROWS`** (`paycalc-periods.js`, beside `updateBhRows(p)`, which iterates it) — a
data-driven array: condition → row IDs → field IDs. It holds the bank holiday rows alone: the Boxing
Day row is shown and hidden BY HAND in `paintPayslipHeader` (`paycalc-payslip-header.js`, beside the Boxing Day
banner it toggles too). A new conditional row can be one entry here, unless it carries something else
to toggle, as Boxing Day does.

**Per-member localStorage namespacing** (invariant 3) — all per-member paycalc keys are prefixed with a
member segment (`myb_pc_<slug>_…`) so two staff sharing a browser cannot read each other's pay data;
`pcPrefix()` is the single source (`paycalc-migrations.js`, "PER-MEMBER NAMESPACING", says how it is
activated). Pre-existing shared/legacy data is **not** silently claimed —
`hasPendingLegacyMigration()` detects it and `paycalc-lightboxes.js` prompts the member (mine → move /
fresh → discard / ✕ → decide later); `resolveLegacyMigration()` applies the choice and sets the
`myb_pc_ns_migrated` guard. Device-level flags (migration guards, "seen this notice",
`myb_pc_ns_migrated`) stay unnamespaced — see `DEVICE_KEYS`. Never build a paycalc key without
`pcPrefix()`/`SK`.

**A "mine" is CLAIMED before anything moves.** `resolveLegacyMigration` writes `myb_pc_ns_claim`
(who answered, which keys) and reads it back before copying; if it will not hold, nothing changes and
the question stays open. While a claim stands nobody is asked and nobody else's answer moves anything;
the claimant's own later loads finish the copy without asking, and the claim goes only once
`myb_pc_ns_migrated` reads back. Every migration read that decides a write, a delete or a flag is a
CHECKED one (`lsGetChecked` / `lsKeysChecked`, `ls.js`): "could not read" is never "absent", and on
any doubt both values stay and nothing advances. A saved payslip period must be an object
(`isSavedPeriodShape`, `paycalc-inventory.js`) — any other JSON is DAMAGED on the screen and in the
backup's preflight, never empty, and is never rewritten for it — Settings' Save included, which says
the payslip kept its old pension figure.

**Backup and restore read the same way.** A backup is built only from a checked list and a checked
read of every value (`collectBackupEntries`, `paycalc-transfer.js`); if any fails, no file or copy is
offered and the card names what could not be read, payslips by payday first. A restore reads every
original it will touch before its first write and stops, writing nothing, if one cannot be read;
its rollback puts each original back and is verified by checked reads, and anything it cannot
confirm is reported as part-restored, never as "nothing was changed" (`applyRestore`).

## Payslip identity — dates first, and a month's payslip

**Date-first payslip identity (owner: "staff don't remember period numbers, they remember
paydates").** Every user-facing reference to a payslip LEADS with its payday and keeps the printed
P-number as the secondary cross-check: the period
selector reads "Paid 3 July 2026 · P16", the Settings chip shows the payday, notes say "your 31 Jul
payslip (P20)", the pension label "for the 3 Jul payslip", breakdown rows date-first. The gold
`#periodBadge` P-chip beside the date strip stays (the date is adjacent; the badge IS the
cross-check). Internal `p.num` keys and `payslipPeriodNum()` are unchanged — display order only.

**Tax-year tabs keep your place** (`taxYearTabTarget`): another year opens on the payslip at the same place in it,
this year on today's, next year on its first, and before a new year's first payday, last year's on its last.

**A month means the payslip PAID in it (owner, 10 Nov 2026).** The Calendar's 💷 Pay button sends
`?month=`, and `periodPaidInMonth` opens the payslip whose payday is in that month — the 💷 in its
grid — never the one whose shifts cover it, which is usually paid the month after. In the one two-payday month a year it
is the first still to be paid, else the later. **Except the month we are in, once its payday has
been paid** (from midday on payday): it opens the payslip being earned now, the next one (owner,
27 Nov 2026). The drawer's Pay pill, with no
month, opens the payslip being earned (the ● one), so the two now agree.

## Year to Date, the year so far and the payslip check

**Year to Date figures are ANCHORED to their source payslip (owner request).** The card records which
payslip the two totals were copied from (`ytdSrcKey(ty)`, a correctable "From which payslip?" select).
The stamp, the re-type move and the picker are four functions in `paycalc-periods.js` whose doc
comments carry the reasoning — `ytdAutoSource` (first entry: the latest PAID payslip),
`ytdSourceToStamp` (legacy figures), `ytdSourceAfterRetype` (figures typed in again over an older
source move to the payslip the take-home line names — never when typed into empty boxes, nor over a
payslip picked in the select on this visit) and `ytdSourceOffered` (from the current payslip's
cut-off the picker offers it too, because payslips are issued before payday).
- **Do not replace the first-entry stamp with a window that records NOTHING until the member picks**
  — a member who never picked would be stamped one payslip LATE on the first open after payday.
- **Figures entered while no payslip of the member's in that year can be in hand are recorded as
  `YTD_SRC_EARLY`, never as nothing** (24 Nov 2026): recording nothing let the first load after the
  year's first cut-off file last year's March totals against April's payslip. A load never re-stamps
  the marker; typing figures in again is a first entry (`refreshYtdSrc`'s `typed`). Pinned by
  `e2e/paycalc-ytd.spec.js` → "typed before the year's first payslip is in hand".
- **The cumulative PAYE method engages ONLY on the payslip immediately after the source**
  (`takeHomeInputs`, `paycalc-calc.js` — rule 5, `p.num === ytdSrc + 1`); any other payslip nulls the Year to Date inputs and falls back to the
  standard non-cumulative method. **That guard is one line and its regression is quiet on screen**:
  the chip and the note follow `computeTax`'s `usingCumulative`, so without it they call the figures
  "in use" on every payslip, beside a £ priced on stale totals. `paycalc-calc.test.mjs` pins it at `takeHomeInputs`;
  `e2e/paycalc-ytd.spec.js` stays green without it (its figures fail the fit check there too).
- **`#ytdUptoNote` and `#ytdStatusChip`** (the header chip, readable while the card is collapsed:
  green "✓ in use" or "✓ for the premium", orange "not in use", plain "→ your 15 Jan payslip" on the source payslip, hidden with nothing to report) are written together by
  `updateYtdNote` (`paycalc-ytd-card.js`) from `ytdAnchorStatus`, whose doc comment says when each is empty and why — "in
  use" is what `computeTax` DID, never what the boxes hold. The source select's placeholder is the
  short "— choose a payslip —"; the two £ inputs carry example-figure placeholders ("e.g.
  18,000.00", "e.g. 2,500.00"), never the zero-like "0.00".
- **The January-HPP pointer is PERIOD-GATED:** `#ytdJanHppHint` ("This is the January payslip your
  Holiday Pay Premium lands on — enter the confirmed figure…") is unhidden by `calculate()` ONLY while
  the viewed payslip is the January one that carries HPP (the same `_hppTy` match that gates the HPP
  take-home add), and only where the HPP card's box can take the figure: the member was employed in
  that tax year (`isTaxYearVisible`), and the payslip may be in hand (`payslipMayBeInHand`) or a
  confirmed figure is stored. The year-round version is in the card's `?` help.
- `buildYtdSourceSelect(ty)` (paycalc-periods.js) offers the year's paid payslips, newest first (plus,
  from its cut-off, the one about to be paid), never one from before a mid-year joiner started.

**The take-home asks for the latest figures, because they change on every payslip (owner, 7 Nov
2026).** A one-off notice cannot keep a monthly figure current, so `#netYtdNudge` under the take-home
£ says *"For a closer tax figure, copy the Year to Date figures from your ⟨date⟩ payslip. Add them"*
wherever copying them would change the estimate on screen. The rule is `ytdUpdateFrom`
(paycalc-periods.js); `renderYtdLine` writes it on every `calculate()` run, and `wireYtdLine`'s button
opens the card at `#ytdPay`. **When it stays quiet, and why, is listed in `ytdUpdateFrom`'s doc
comment**: a paid payslip, the year's first, a week 1 / month 1 or NT code, a misfit (invariant 18),
an unrecognised code, a pre-start payslip, figures already in use or from this payslip or later, and
until the payslip to copy from can be in hand. Its code reading is `readTaxCode`, cross-checked
against `computeTax` over every code in `paycalc-periods.test.mjs`. It is also quiet beside a
confirmed payslip on the developer's device, which is no estimate.

The card's hint asks for the tax code to be checked against the same payslip, for the reason in the
"Check against your payslip" paragraph below: with the wrong code the figures make the estimate worse.

**"This tax year so far":** `#ytdYearSoFar` (a standalone `.pc-side` child) sums the year's ENTERED
payslips — `computeYearSoFar(ty, opts)` in **`paycalc-year-summary.js`** (its header says what it
re-runs and why) re-runs the same engine headlessly per paid payslip, non-cumulative, honouring the
per-period `slSkip` and the stopped-deductions cutover, each payslip rounded as the result card shows
it (`takeHomePay`), plus a projection deliberately labelled rough. A ticked lump (back pay, the Holiday
Pay Premium) joins the projection ONCE at its own net — a lump on a payslip still to be paid, or paid with
no hours saved yet, too (owner, 16 Dec 2026), priced on its saved hours or else its contracted pay — and is never in the
per-payslip average it extrapolates. Rendered by `renderYearCard`
(`paycalc-year-card.js`) after every `calculate()`; one quiet line names the gaps; corrupt
periods surface a "may be too low" warning (no silent caps). Unit-tested by
`paycalc-year-summary.test.mjs` through the REAL calc engine.

**Provenance chips:** `#provChips` on the result hero names what fed THIS number (the chips are listed
in `buildProvChips`'s doc comment, `paycalc-breakdown.js`): cumulative tax a neutral chip, a lump ADDED the money-added chip (`.prov-chip--add`).
EMPTY (`:empty` hides the row) on a normal payslip. The back-pay/HPP *banners* remain the opt-in
OFFER surfaces; a chip is the compact receipt once a figure is IN.

**"Check against your payslip":** under the take-home tile and its share bar (Release 7), a £ input
(`#actualNetInput`) where the member types the take-home printed on the real payslip.
- **It appears from the payslip's CUT-OFF**, not its payday — `payslipMayBeInHand` in
  `paycalc-periods.js`, the same rule the Year to Date picker uses, because a payslip arrives before it
  pays and that is when a member compares it.
- The pure `buildActualCheck(actual, estimated, used)` in `paycalc-breakdown.js` (tested) renders a
  calm verdict — exact match / within £2 / ≤£25 close / larger. NEVER red — a mismatch is information,
  not an error. Its doc comment holds the bands and these rules, each with its measured case:
  **a gap names THIS estimate's own settings first** (`used` — the code `computeTax` read and the
  pension deducted — never a guess about the payslip), **the tax code goes before the Year to Date
  advice deliberately** (with a wrong code those figures make the next estimate WORSE: £23.20 out
  without them, £207.60 with them), **a code the engine does not recognise is never quoted as
  applied** (`recognised: false`), and where Year to Date figures are in use **a large gap also names
  the payslip they count from** (`used.ytdFrom`).
- **A pension the typed line proves right to the penny is dropped** (call 3, `paycalc-check-evidence.js`);
  the tax code is ALWAYS named. The verdict is not a live region: `#actualVerdictSpoken` speaks it on `change`.
- The figure persists in the period blob (`actualNet`). **"Entered" is `isDataEmpty` everywhere, "Entries
  saved" too** (owner, 18 Dec 2026): it, or the payslip's own pension, alone is saved, not entered.
