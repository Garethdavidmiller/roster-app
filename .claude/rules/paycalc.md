---
paths:
  - "paycalc.html"
  - "paycalc-*.js"
  - "paycalc.css"
  - "paycalc-*.css"
  - "pay-audience.js"
  - "test/paycalc-*.test.mjs"
  - "e2e/paycalc*.spec.js"
  - "e2e/paycalc-helpers.js"
---

# Pay calculator — the rules

**This is the Pay Calculator's contract: what an editor must not break.** It holds the numbered
invariants, the payroll and design decisions that are not changed without the owner, the payslip's
own line names, and the real-payslip regression net. **The pay figures — grade rates, London
Allowance, pension steps, award dates — and the mechanics behind each card are in
`docs/PAYCALC_REFERENCE.md`, which is now their one home**; open it before changing a figure or a
card's behaviour. How an award reaches the back-pay card and the mid-year rate step is in
`docs/PAYCALC_BACKPAY.md`. Unverified pay claims are `VAL-PAY-*` rows in `VALIDATION_REGISTER.md`, cited by ID.

## Invariants

If you are about to change how a figure reaches the screen, you are probably about to break one of these. Each states WHAT must hold; the WHY is in `docs/PAYCALC_REFERENCE.md`, `docs/PAYCALC_BACKPAY.md` or
the module header.

| # | Invariant | Where it lives |
|---|---|---|
| 1 | **A figure not on record is never guessed.** A blank box the member can complete beats an inferred number that looks authoritative — the rate lock keys off the RECORD, never off box contents. | `paycalc-backpay-state.js` · `paycalc-calc.js` (`AWARD_RATES`) |
| 2 | **The form ↔ saved-data round trip is symmetric.** Write → read → write must return the same thing. Four money-affecting defects in a row were all an asymmetry here. | `paycalc-form-data.js` |
| 3 | **Every per-member key carries `pcPrefix()`; device flags never do.** And a retired device flag stays DECLARED — deleting one reclassifies it as member data and fires the ownership prompt at people who have none. | `paycalc-migrations.js` |
| 4 | **A tax year's holiday premium is paid on the FIRST JANUARY PAYSLIP OF THE FOLLOWING YEAR** — outside that year's own window. Four hand-rolled copies got this wrong; there is now one. | `paycalc-hpp-schedule.js` |
| 5 | **Back pay is not fed into HPP.** Whole-year settled pricing already includes the award uplift, so adding the lump double-counts it. Pinned on the real path by `paycalc-backpay.test.mjs` ("a computed, ticked and saved lump leaves the premium estimate exactly where the hours put it") and `e2e/paycalc-cards.spec.js` ("ticking the back-pay lump into the take-home leaves the holiday premium estimate alone"). | `paycalc-hpp.js` |
| 6 | **London Allowance does not accrue HPP.** It is a fixed allowance paid every period, including while on leave. | `paycalc-hpp-reads.js` (`_varPayForPeriod`) |
| 7 | **HPP is never pro-rated for a joiner.** It accrues on actual extras done, so a part-year lump is naturally lower without any scaling term. | `paycalc-hpp-reads.js` (`_varPayForPeriod`, which carries no pro-rate term) · `PAYCALC_REFERENCE.md` → *Members with `startDate`* |
| 8 | **The hourly rate is fixed by grade and never stored.** Deriving it removes the whole stale-saved-rate failure class. | `paycalc-settings.js` |
| 9 | **Sunday-on-BH: Sunday wins (`dow===0` before `isBH`; Gareth, May 2026). BH + RDW is additive**, never a replacement. | `paycalc-roster-suggestions.js` (the suggestion engine; `paycalc-calc.js` only prices the hours) |
| 10 | **`validateBackup` is the trust boundary, and restore is a REPLACE, never a merge.** A backup is a file from somewhere; these are pay figures, not approximations. What it replaced can be put back until the tab closes, and only from there: never a second copy in `localStorage`. | `paycalc-transfer.js` · `paycalc-restore-note.js` |
| 11 | **The roster-assist never infers an ambiguous category** (swap shifts, rest-day weekday overrides) — and **viewing a period never persists it**. The settled exceptions are a plain `shift` on a rest-day SATURDAY or BANK HOLIDAY: the record's type decides, and it prices as a moved day, never RDW or Bank Holiday Overtime (owner, 19 and 20 Nov 2026 — *Chiltern Saturday payroll*, under Payroll rules below). | `paycalc-roster-suggestions.js` · `paycalc-payslip-saving.js` |
| 12 | **A pension opt-out is DATED, and the date is EDITABLE in both directions.** It applies from the payslip the member named onwards and never earlier — a period storing `null` takes the period default, so a timeless flag rewrites history (measured: £115.92 onto one 2025/26 take-home). An empty or unreadable timeline means CONTRIBUTING. Correcting the date must MOVE the spell's start (`withOptOutStartAt`), and un-ticking must END the spell at the payslip on screen (`withRejoinAt`) — recording a raw change at a payslip silently swallows a forward correction and turns every rejoin into an erasure. A start moved to or before an earlier rejoin is refused (`withOptOutStartAt` returns the timeline unchanged), so a spell that has already ENDED is left alone. | `paycalc-pension.js` |
| 13 | **A role with no confirmed rates gets no figure at all**, rather than a caption over somebody else's — and nothing sends such a member to the page either (the Calendar's premium notice asks the same function, `calendar-notices.js` → `THEIRS`). **It is the role AT THE TIME** (owner, 16 Nov 2026): a member is admitted when they held a priced grade on any day of the payslips the page shows, or today, and each payslip with a day under a role with no rates shows NO figure (`unpricedPayslipLine`) — never CEA's rate in its place, on any surface. | `roster-data.js` → `gradeForRole` · `pay-audience.js` → `payCalculatorPrices` · `paycalc-grade.js` → `payslipPriced` · `functions/pay-reminder.js` (the pay reminder push goes to CEA and CES members only — owner, 10 Nov 2026) |
| 14 | **The first period of an award window is a FRACTION**, not a whole period — its shifts run back into March and the award starts 1 April. Counting it whole made the lump 19% high against a real payslip. The rule is unit-tested; the thing that can silently regress is the window's accrual PASSING it, so `paycalc-backpay.test.mjs` drives the real `calcBackPay` against a fake `document` and asserts the returned £, alongside the rendered £ in `e2e/paycalc-backpay.spec.js` ("the back-pay lump scales the first period"). ONE accrual of the window, `accrueAwardWindow`, prices the lump and part 4's estimate. | `paycalc-backpay-accrual.js` → `accrueAwardWindow`, `awardWindowFactor` |
| 15 | **What a pay key IS has ONE authority, and an unrecognised one is carried, never dropped.** `paycalc-inventory.js` classifies; the backup summary, the card's itemised list and the damage preflight all ask it. A hand-written list restating the key vocabulary silently under-reported tax years — and a backup states what it holds ITEMISED, because a payslip count describes neither side of a replace. | `paycalc-inventory.js` |
| 16 | **The HPP and back-pay card HEADERS are the app's passive teaching of two entitlements, and the only route that reaches a member who does not already know to go looking.** Their collapsed title + hint say WHAT the money is as well as WHEN it comes ("Extra pay each January for the overtime and rest-day pay your annual leave missed — look for the green note on that payslip"; lengthened by the owner, 28 Nov 2026) — that is where a colleague who has never heard of HPP learns it exists. The result banners that promote both are gated on a STORED estimate (`_hppAvailableHere`, `_bpAvailableHere`), which needs prior-year hours — so the member who most needs the teaching gets no banner (the "Coming up" rows are their route). The guide explains each too, but nobody who has never heard of HPP opens a guide looking for it. Never hide, group or shorten these headers without an owner decision; the case that nearly did is DECISIONS.md → "More pay tools" … DECLINED, and the principle is CLAUDE.md → "Plain English that TEACHES". | `paycalc.html` (card headers) · `paycalc-price-and-paint.js` (banner gates) · `paycalc-lumps-coming.js` |
| 17 | **A payslip is priced at the grade held on its days** (owner, 13 Nov 2026). The roster dates a grade (`roleHistory`), so a promotion re-prices nothing before it; a payslip that SPANS one is each grade's rate weighted by its days, UNROUNDED — `calculate()` asks `periodRate`, never the field's two decimals, which would leave 140 contracted hours 21p short of 35 at one rate and 105 at the other. A grade chosen by hand covers WHOLE payslips from the one the member names, up to the next one chosen, and only the roster's own dates split one. A member who never changed grade is priced to the last binary digit as before (`byDays` hands back the shared figure itself). The back-pay card prices ONE grade: a promotion on the roster inside an award's months fails a data test, and one chosen by hand is said on the card (`awardGradeSpan`). By days is the owner's reading, not yet a payslip's: VAL-PAY-005 holds it open until the real one settles it. | `paycalc-grade.js` · `paycalc-settings.js` (`periodRate`, `settledRateFor`, `awardGrade`) · `paycalc-grade.test.mjs` · `paycalc-grade-wiring.test.mjs` |
| 18 | **Year to Date figures are used only when they FIT the tax code** (owner, 15 Nov 2026; both directions from 21 Nov). Tax Paid more than £2 over OR under what the code takes, worked out over the year, by the payslip the figures came from did not come from that code worked out the normal way: the payslip is then taxed ON ITS OWN and the line under Income Tax shows both figures. Over the code read as £0 tax and "a refund may be due"; under it charged the whole year's "shortfall" on the next payslip — most often a Settings code with less tax-free pay than the payslip's, or figures filed one payslip early. K codes are checked only over: the 50% limit leaves their Tax Paid short by design. | `paycalc-calc.js` → `computeTax` (`ytdMisfit`, `YTD_FIT_TOLERANCE`) · `paycalc-calc.test.mjs` ("must fit the tax code") · `e2e/paycalc-ytd.spec.js` ("cannot come from the tax code") |
| 19 | **Every write of a member's pay data goes through the write gate, which refuses while anything is unread** (`paySet`, `payDel`, `paySetVerified`, `payDelVerified`, `paySetBothVerified`) — never ls.js's own writers, so a new writer cannot forget "nothing writes until a read has worked". The exemptions (a migration, a load's conversion, a restore) are argued in the test. | `paycalc-store.js` · `paycalc-store-parity.test.mjs` |

Unverified assumptions behind these figures are in `VALIDATION_REGISTER.md`, not here; the back-pay
accrual and the 28 Aug 2026 award step were settled against a real payslip and are in that file's
*Closed* section.

## Where the detail is

| You are changing | Read first, in `docs/PAYCALC_REFERENCE.md` |
|---|---|
| a rate, the London Allowance, a pension step, an award | → Current rates — the pay figures · When the NEXT award is announced · The tax year rollover |
| the Holiday Pay Premium card | → The Holiday Pay Premium — the amount source · Members with `startDate` |
| the back-pay card, the mid-year rate step | **in `docs/PAYCALC_BACKPAY.md`** → Back pay · THE FIRST PERIOD IS A FRACTION · One award per tax year · The mid-year rate step in the main calculator · The back-pay assembly — three rules |
| the pension opt-out | → Not in the pension scheme — a TIMELINE, not a flag |
| grades, the refusal card, a promotion | → Grades — who is priced, and at which grade |
| the roster-assist, Fill from calendar | → The roster-assist hint bar · Paydays, cut-offs and the roster-assist |
| tax, NI, student loans, premium days | → Payroll rules — the detail · Deductions STOP from a specific payslip · Premium days, absence and Other days |
| the Year to Date card, the year so far, the payslip check, how a payslip is named | → Year to Date, the year so far and the payslip check · Payslip identity — dates first, and a month's payslip |
| the desktop grid, the sticky bar, storage keys | → Layout decisions · State management · New-starter visibility clamp |

## Payroll rules — do not change without confirmation

Each is one line here; how it works, and the measurement behind it, is the reference's matching
section.

**Statutory deductions — HMRC methods, corrected against real payslips.**
- **Student and Postgraduate Loan (`computeSL`): only the DEDUCTION is floored to a whole pound** —
  never the excess before the rate, which gave £213 on the reference P2 payslip where the real figure
  is £214 (`PAYSLIP_ACTUALS.sl` in `paycalc-calc.test.mjs`).
- **National Insurance's four-weekly limits are the ANNUAL figures ÷ 52 × 4, rounded UP to the pound**
  (£967 and £3,867), never four of the weekly ones (`niLimit`).
- **National Insurance is rounded to the penny band by band; income tax is rounded DOWN to the
  penny**; both, and the loans, are worked on Taxable Pay TO THE PENNY, as printed. The take-home is the
  summary's rows subtracted as shown (`pricePayslip`), so they add up.
- **Plan 5 is not repayable in 2025/26**; one undergraduate plan and a Postgraduate Loan can apply
  together, summed.
- **`readTaxCode` is the ONE reader of a tax code** — W1, M1, X and a payslip's printed variants;
  "NC" is not HMRC's marker and stays unrecognised.
- **An over-collected cumulative year that fits its code is REPORTED, never netted** — one mistyped
  Year to Date figure would otherwise invent money.
- **HMRC's 50% limit is applied to K codes**, the only ones whose working can reach it; any other is
  bounded by what the pay leaves (`payLimited`).
- **Cumulative PAYE needs BOTH Year to Date figures, and `0` is a figure** — weakening the `&&` charged
  more than twice the true deduction on the 13 Feb 2026 fixture payslip.
- **Deductions STOP from a specific payslip**, never by setting the plan to None, which strips earlier
  payslips too. **The wording is the observable fact, never "repaid in full"**: a loan moved to direct
  debit stops being deducted with a balance still owed. A gap (on, off, on) is the per-payslip `slSkip`;
  **a range or bulk editor was REJECTED (owner, Jul 2026)** — do not add one until a second member
  needs it.

**Premium days.**
- **Chiltern Saturday payroll: the RECORD's type decides, never the base roster alone** (owner,
  19 Nov 2026). On a rest-day Saturday an `rdw` record is RDW; a plain `shift` is a working day moved
  there and pays as a rostered Saturday inside the contracted hours. **A rest-day bank holiday follows
  the same rule** (owner, 20 Nov 2026).
- **Boxing Day (the literal 26 December) is always 3×, even on a weekend** — its check runs before the
  Sunday and Saturday branches; the substitute bank holiday is an ordinary BH (Gareth, Jul 2026).
- **Absence is FULL PAY and pays as the day underneath** (owner, Jul 2026): a base rest day under
  absence contributes NOTHING (the overpay guard for blanket "OD" weeks). **AL is deliberately not
  resolved this way.**
- **Training and the other Other days pay as the day underneath**, only through `resolveOtherPay`
  (`other-day.js`) — never inline the mapping. A member is never paid less than the rostered shift.
  **Sundays, Christmas Day and Boxing Day are never training days** (Gareth: Jul 2026 and 21 Nov 2026),
  so a legacy one there prices as the day underneath and earns no day in lieu (owner, 25 Nov 2026).
- **A bare pattern `TRG` on a bank holiday suggests the 7-hour day** (`BARE_TRAINING_DAY_MINS`,
  owner, 7 Nov 2026), flagged `defaulted7h` so the hint says it is an estimate (invariant 1).

**Back pay.**
- **Always backdated to 1 April; the paid-in month is EXCLUDED** (Gareth, Jul 2026). The award year is
  `viewedAwardTaxYear`; the window is `awardWindow`, its first period scaled from `_awardBackdateDate`
  (1 April). **Do not re-add a "backdated from" field** — it always resolved to 1 April.
- **The estimate is automatic; joining the take-home is OPT-IN, off by default** (owner, Jul 2026).
  `takeHomeInputs` gates it on the tick and on the paid-in payslip being the one on screen; the
  rendered £ is pinned beside the banner sentence, because only a browser sees the two disagree.
- **The back-pay card says each fact once, and the STORY leads it** (`bpStoryHtml`). Do not re-add a
  static explainer above the story.
- **A decided award sets its paid-in payslip automatically, and a confirmed award's rates are locked
  from the record** — never from a box's contents (`paycalc-backpay-state.js`).

**Rates and allowances.**
- **The hourly rate is fixed by grade and never stored** (owner: "those should be fixed to the role";
  invariant 8). Grade, Tax Code and Pension are the editable settings.
- **Do not invent Dispatcher values** — its rates and terms are not on record; a grade with
  no confirmed rates refuses (invariant 13), and the refusal is worded for its reader (owner,
  7 Nov 2026; `paycalc-role-card.js`).
- **A roster grade that differs from a CHOSEN one is ASKED about, never applied** (owner, 10 Nov 2026).
- **The pay figures change only on evidence class B** — a real payslip or a confirmed award, never a
  rumour (`MAINTENANCE_CALENDAR.md`). A pay award moves the pension too, so read the
  `Smart RPS CR Scheme` lines off the award payslip AND the one before it.

## Tax-free pay: HMRC's weekly figure on the Year to Date path, never the one-payslip estimate (measured)

HMRC grants the TOP of a code's £10 band (1257L = £12,579), a K code's too, and grants it by the WEEK, rounded up to the penny
(`freePayWeek`). `computeTax` uses that on the CUMULATIVE path (Year to Date figures entered) and for a week 1 / month 1 code, and NOT on the
one-period estimate of a cumulative code, which is (code × 10) ÷ 13. Twelve real payslips, Feb to Dec 2026: cumulative, all twelve to
the penny (the yearly figure ÷ 13 took 40p too much on four); one-period, 10 of 12 without the 9 and 9 with it, as the thirteen of 2025/26
found (9 of 13 against 7). **Do not "make them consistent" in either direction.** No K-code or week 1 payslip has been seen.

The **"Any other payslip adjustment"** box is added to pay and taxed (owner decision, Oct 2026): an
expense refund does not belong in it, and the row and the guide say so.

## Design decisions — do not change without the owner

- **One premium figure per tax year** (call 11, 19 Dec 2026): only `hppFigureFor` works a year out, from storage;
  only `keepYearFigure` stores it. The card leads with the year the next January payslip carries; one year per
  block (`hppBlockYear`). PAYCALC_REFERENCE.md says how.
- **Viewing a payslip never saves it** (invariant 11). The roster-assist's gold figures are
  display-only until the member acts: typing anything into the period saves them with it (implicit
  acceptance), as do the "Fill from calendar" buttons.
- **A payslip is named by its payday first** (owner: "staff don't remember period numbers, they
  remember paydates"), with the printed P-number as the cross-check: "Paid 3 July 2026 · P16". Internal
  `p.num` keys are unchanged (the reference's "Payslip identity").
- **A month means the payslip PAID in it** (owner, 10 Nov 2026): the Calendar's 💷 Pay button opens the
  payslip whose payday is in that month (`periodPaidInMonth`) — **except the month we are in, once its
  payday has been paid, which opens the next payslip** (owner, 27 Nov 2026).
- **Year to Date figures are anchored to the payslip they came from** (owner request). The
  first-entry stamp always records something: figures typed before any payslip of that year can be in
  hand are `YTD_SRC_EARLY`.
- **The cumulative method engages ONLY on the payslip straight after the source** (`takeHomeInputs`,
  rule 5). **That guard is one line and its regression is quiet on screen** — the chip and the note
  follow what `computeTax` did — pinned by `paycalc-calc.test.mjs` at `takeHomeInputs` and by `e2e/paycalc-ytd.spec.js`.
- **The take-home asks for the latest Year to Date figures wherever copying them would change the
  estimate** (owner, 7 Nov 2026; `ytdUpdateFrom` says when it stays quiet).
- **"Check Your Payslip" says what each line should be; they answer Same or Different** (owner;
  `paycalc-check.js`). Folded, near the top. A match is no all-clear. A difference is NEVER red (a typing slip is); tax code before
  Year to Date advice; their own side first (owner), no nudge to delete hours. The NEXT asks
  if it was put right (`paycalc-check-owed.js`).
- **A new starter sees only the tax years from their joining year** (`computeEarliestVisiblePNum`);
  members with no `startDate` and `noProRate` secondment returns are excluded.
- **Shared legacy data is never claimed silently**: the member is asked (invariant 3).

## Layout decisions

The mechanics and the measurements are the reference's "Layout decisions"; the CSS half of each rule
is commented in `paycalc-layouts.css` (the ≥1024px block).

- **Desktop workspace layout (owner-approved "fill column 3"): the grid is declared on `<main>`, not
  `.app`**, and the workspace is ONE grid row holding two wrappers — `.pc-work` across the two work
  columns and `.pc-side` in column 3 — so neither column's height can open a void in the other.
- **Never give a note a grid row of its own**: an empty row still takes its row-gap. The notes are
  `.pc-work`'s first children (`e2e/paycalc-layout.spec.js`).
- **The occasional cards stack in the column-3 sidebar, never 2-up in the work columns.**
- **The result card is NOT sticky**; `#stickyTotal`, the fixed bottom bar, is the sole
  keep-the-£-visible mechanism on every width.
- **Below 1024px nothing moves**: the cards stack in DOM order, and on desktop the work column's order
  is in the DOM too, because CSS `order` moves the paint and not the Tab order.
- Verify a layout change with a rendered screenshot at 1366 and 1440, not only the geometry e2e.

## Payslip line names — match these EXACTLY (source of truth)

**Principle:** the pay calculator is only useful if staff can find each figure on their actual
Chiltern payslip. So every "Shows as … on your payslip" pointer, field label and notice MUST use the
payslip's own wording verbatim — never a paraphrase. The authoritative source is the real payslip; the
figures used by the regression tests live in the gitignored `test-fixtures/payslip-actuals.local.js`
(`gross` = the payslip's **"Taxable Pay"** line). When the calculator gains a new pay item, find its
exact payslip line name first and quote it.

**There are TWO payslips, and staff can download either** (owner, 27 Dec 2026): **H** has an Hours column (hours, rate and amount, with a line
a week for overtime, RDW and Sundays); **P** has none (the money alone, one line a kind). Where they differ both are below, and one name on its
own is on both. `paycalc-check-names.js` holds them for the check, which asks which is theirs; anywhere else says both. P also prints: back pay as
each line's own name + `(Back Pay)`; an absence as `Absence Offset` and `Absence Payment`, which cancel, and `London Allowance (Abs. payment)` with
`SSP`; and, past fifteen lines, the rest added up as `Other`. A tax code prints as `1257L / 0`: the 0 means NOT week 1.

| In-app item | Exact payslip line name | Rate |
|-------------|-------------------------|------|
| Pension contribution | `Smart RPS CR Scheme` | — |
| Year-to-date pay figure (for accurate tax) | `Taxable Pay` in the **Year to Date** box: **bottom left** (owner, 22 Oct 2026), or on P lower down on the right, under `Year-to-date` and not `This Period` | — |
| Year-to-date tax figure | `Tax Paid`, same box | — |
| Contracted hours | H: `Basic Pay` · P: `Basic Pay` (often a minus) + `Ord Basic Pay @ 1.0` | basic |
| London Allowance | `London Allowance` | fixed |
| Saturday (rostered) | `Ord Basic Pay @1.25`; on H a second `Basic Pay` line, at the higher rate | 1.25× |
| Bank Holiday worked (rostered) | `Bank Holiday Rostered 1.25` | 1.25× |
| Bank Holiday overtime | `Bank Holiday Overtime 1.25` | 1.25× |
| Overtime | `Overtime 1.25` | 1.25× |
| Rest Day Working | `RDW 1.25` | 1.25× |
| Rest Day Working — Sunday | `RDW Sun 1.5` | 1.5× |
| Boxing Day | `Bank Holiday Overtime 3.0` | 3.0× |
| Holiday Pay Premium (annual January lump) | `Holiday Pay Premium` | 7.69% (4/52) of variable pay |
| Peer training | shows as **extra basic pay** (no distinct line) | basic |
| Taxable pay, this payslip | H: `Pay And Allowance Totals` (middle) · P: `Payments` (bottom left); pension taken off. On H `Taxable Pay` is the YEAR's | — |
| Take-home | H: `Credited to Bank` (bottom, in the middle) · P: `NET PAY` (bottom right) | — |
| Income Tax · National Insurance · Student Loan | `Tax` · `NI - A` (the category letter) · `Student Loans` | — |

**Year to Date:** always spell it out as "Year to Date" (never bare "YTD") and call the two figures
exactly `Taxable Pay` / `Tax Paid` — NOT "Gross Pay" (the Year to Date figure is taxable pay,
post-pension, not gross). Do not invent friendlier names for these — the whole point is that they
match the payslip box.

## Example payslips — the real-payslip regression net

**The pay-maths regression net is thirteen REAL 2025/26 payslips, and they are not in the
repository.** `test-fixtures/payslip-actuals.local.js` is gitignored (`*.local.js`): Firebase
Hosting's `test-fixtures/**` exclusion does not bind the GitHub Pages mirror, which serves the repo
root (measured: 200 on the mirror, 404 on the canonical origin), so keeping the bytes out is the only
rule both origins obey. `sw-asset-check.test.mjs` guards the `.gitignore` line; the history left in
git is `KNOWN_LIMITATIONS.md` → "Real payslip figures stay in git HISTORY".

- **On any other checkout the regression SKIPS, loudly and by name; ABSENT is a skip, BROKEN is a
  failure** (presence is read off the filesystem, not from an error code), and `test-fixtures/payslip-actuals.example.js` documents the shape and is never imported
  (the header of `paycalc-calc.test.mjs`).
- **Before changing pay maths (tax, NI, thresholds, variable pay), run `npm run test:payslip-local`**,
  which FAILS without the fixture, so its green means the real comparison ran. `_varPayForPeriod`
  regressions: `paycalc-hpp.test.mjs`.
- **2026/27 is filled slip by slip** in `test-fixtures/payslip-actuals-2627.local.js` (gitignored too),
  checked by `paycalc-payslips-2627.test.mjs`: each row carries its slip's own Year to Date pair, so one
  slip is a complete check and gaps are fine. Absent is a loud skip in both lanes. Its header names each figure.
- **That green covers a year that has ended.** The current year is locked by
  `paycalc-current-year.test.mjs`, built on the freeze (to Apr 2031); its header says why its
  uprated literals are a change-detector, not a truth-oracle.
- The **device-local** actuals overlay is developer-only: `paycalc-price-and-paint.js` reads `readPayslipActuals()`
  from localStorage, gated by `isActualsDev`, imported per device and never served.
