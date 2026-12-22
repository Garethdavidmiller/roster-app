# Pay calculator — back pay and the mid-year award step

**This holds how a pay award reaches the Pay Calculator once its figures are on record: the
back-pay card (always backdated to 1 April, the first period as a fraction, one award per tax year),
the mid-year rate step in the main calculator, and the three rules of the back-pay assembly.** The
figures themselves — grade rates, London Allowance, pension steps, award dates — stay in
`PAYCALC_REFERENCE.md` → Current rates, their one home, with what to do when the next award is
announced; any amount below is a worked example, not a rate to copy. The rest of the calculator's
mechanics, layout and state are in `PAYCALC_REFERENCE.md` too, and the invariants an editor must not
break are `.claude/rules/paycalc.md`.

## Back pay

**Back-pay lump sum — always backdated to 1 April, paid-in month EXCLUDED (confirmed by Gareth Jul
2026).** **The award is always backdated to the April period** of the award tax year — Chiltern's
pay anniversary. The award tax year is `viewedAwardTaxYear()` (`paycalc-backpay.js`); the window's lower
bound is that year's first payslip (`awardWindow`, `paycalc-backpay-accrual.js`), scaled from 1 April
(`_awardBackdateDate` → `awardWindowFactor`). **Do not re-add a user-facing "backdated from" field** — it
always resolved to 1 April, so the choice was noise.

### THE FIRST PERIOD IS A FRACTION

**Settled against the real payslip (VAL-PAY-001).** A period is 28 days
of SHIFTS paid six days after its cut-off, so the first period of a tax year covers work done largely
in **March** — and the award is backdated to **1 April**. Counted whole, the accrual was 19% high
(£977.69 against £821.68 actually paid). `awardWindowFactor(p, backdatedFrom)` scales that period's
whole accrual to the days on or after 1 April (4/28 for 2026/27); every later period returns 1. The
London Allowance proves it — a flat per-period uplift with no hours in it, so it isolates the window:
(4/28 + 4) × £9.94 = £41.18, exactly the arrears inside that payslip's London line. Premiums are scaled
by the same factor even though payroll paid the part-week's premiums in full: hours are stored per
PERIOD with nothing finer to apportion, and inventing a weekly split from period totals would look
more precise and be less true.

### One award per tax year

**Back-pay is per tax year — one award per year, each with its own old→new rates.** A pay rise happens
once a year, backdated to 1 April, and is usually PAID mid-year as a lump when agreed (2025/26 landed
on the 24 Oct 2025 payslip — the same date as `londonAllowFrom`). The reasons behind the mechanics
below are in the comments of `prefillBackPay`, `restoreBpState` and `calcBackPay` (`paycalc-backpay.js`).
- **The card FOLLOWS the viewed payslip's award year** (`currentPeriodNum()`), and its state is **per
  tax year** — `bpKey(ty)` → `myb_pc_<slug>_bp_state_<year>` (mirrors `hppIncKey`) — so each year's
  rates, mode, manual amount, paid-in and tick persist independently and the include-tick never resets
  on a year switch. Saved in `calcBackPay` only once the member has changed that year's card, or once
  that year already has a saved blob — **viewing alone writes nothing** — and restored by
  `restoreBpState()` at init. `syncBackPayForViewedYear()` (`paycalc-backpay.js`) runs on EVERY period
  change, not only while the card is open; the lump joins take-home only on its own paid-in payslip
  (`takeHomeInputs`, rule 1).
- **Amount source toggle (`bpMode`):** COMPUTE the lump from your hours or ENTER the figure from your
  payslip (`#bpManualAmt`). The **current award defaults to compute**; a **prior/already-paid award
  defaults to enter-from-payslip** (`_defaultBpMode`). `applyBpMode()` toggles `#bpComputeFields` /
  `#bpManualWrap`.
- **The paid-in list is bounded to the award's own tax year**
  (`buildBackPayPeriodSelect(firstPNumOf(ty), lastPNumOf(ty))`), so a cross-year selection cannot survive a
  switch. Default = the **real payment period** for a settled award (the first payday ≥
  `awardFromForYear`), else the **next payday** (`todaysPeriodNum()`, not the selected period).
- **A DECIDED award sets its paid-in automatically** (owner: "that should be automatic"): with its
  payment date on record (`awardFromForYear(ty.label)`) the "which payslip carries this lump?" selector
  is HIDDEN and set for the member; it shows only for an as-yet-undecided future award.
- **A CONFIRMED award's rates are enforced and locked from the record** (`!ty.rateUnconfirmed` and a
  `londonAllowFrom` — a year the rollover added locks nothing, and its lump is an estimate):
  `calcBackPay` WRITES the `AWARD_RATES`/`TAX_YEARS` figure into each compute-mode box whose figure is
  on record and locks exactly those (the lock rules: The back-pay assembly, below). A figure NOT on record (the CES
  2025/26 award's old rate) leaves its box permanently editable. The "Pay rise %" helper
  (`#bpRisePctField`) shows only for an unconfirmed future award. Manual mode is unaffected.
- **The rates come from `AWARD_RATES`, never the mutable `GRADES` default**, so confirming a later
  award can never corrupt an earlier award's "old" rate. For an unconfirmed year `prefillBackPay` fills
  OLD = `award.pre`, and NEW from the `PENDING_AWARD_PCT` estimate (`applyBpRisePct()`,
  framed by `#bpEstimateNote`). A grade/year with no recorded `pre` leaves the OLD box blank — never
  guessed.
- **The award-application date is single-sourced** as the year's `londonAllowFrom` (read via
  `awardFromForYear(tyLabel)` — NOT stored on `AWARD_RATES`), and `isPreAwardPeriod(p, grade, tyLabel)`
  is the one shared predicate — called by `getRateForPeriod` and by `periodRate` (`paycalc-settings.js`),
  the one answer to "what rate was this payslip paid at", which `calculate()`, the rate field
  (`updateRateForPeriod`) and the Settings summary (`settingsSummary`, `paycalc-settings.js` — repainted
  by `confirmSettings`) all read.
- **Accrual correctness** (each reason is beside its line in `calcBackPay`/`prefillBackPay`): (a) stop
  at `awardFromForYear` for a settled award — periods paid on/after it owe £0; (b) cap at
  `todaysPeriodNum()` (today, not the SELECTED period); (c) **exclude the paid-in period itself**
  (`_capPNum = Math.min(bpPNum ? bpPNum - 1 : Infinity, todaysPeriodNum())`) — that month is already on
  the NEW rate; (d) **re-prefill the rate boxes when the award year changes** (`_lastAwardYear`), so one
  year's estimate never lingers under another year's label.
- **Pure maths:** the per-period arithmetic is `_accrueBackPayPeriod` (pure, unit-tested in
  `paycalc-backpay.test.mjs`) — `calcBackPay` only maps DOM/storage to numbers and renders. Do not
  re-inline the arithmetic. The empty state renders in the **notice** element; an inverted RATE pair is
  said by the story and the notice ('rate-order'), and an inverted LONDON pair beside a good rate pair
  shows `#bpOrderWarn` (the lump is then priced without its London part) — never both for one fact; the paid-in notice is past-tense once that payslip may be in hand (its cut-off).
- **Tax-year chip:** the back-pay, HPP AND Year to Date card headers each carry a `.card-year-chip`
  (`#bpYearChip` / `#hppYearChip` / `#ytdYearChip`), set by `paintPayslipHeader` (`paycalc-payslip-header.js`) from the viewed period's
  tax year, in the COMPACT form ("26/27"); the tax-year TABS keep the full "2026/27". **The longest
  title ("🏖️ Holiday Pay Premium (HPP)") fits one line at 375px with 2px to spare** — measure at 375px
  before widening the chip, the header gap or the title (`shared-cards.css`, beside `.card-header h2`;
  css-tokens.md → card-header system).

**The back-pay card says each fact ONCE** (owner's phone-screenshot review), all owned by
`calcBackPay` (its comments say why at each step):
1. **A fully confirmed award collapses the two Old→New rate rows into one compact read-only
   `#bpRatesLine`** ("🔒 On record — hourly rate £A → £B · London Allowance £C → £D a payslip"). The
   boxes (`#bpRateField`/`#bpLondonField`) stay in the DOM hidden — they remain `calcBackPay`'s value
   store — and SHOW whenever any figure is NOT on record, so hand-completion still works.
2. The tile's basis then reads "From your payslips · N of N entered · 🔒 rates on record" — the rates are
   never stated twice — and adds "missing payslips counted at basic-rate arrears" while the card names any.
3. **The notice does not restate the paid-in payslip** whenever `bpP` is set — only how the lump is taxed
   ("as pay on that one payslip", never "in full", C8; a link to Year to Date) and the missing-hours line. With
   no figure, the story says what to do and the notice only why ("No figure yet: …").
4. **"Enter the amount from your payslip" is DISABLED until the paid-in payslip can be in hand**
   (`payslipMayBeInHand`). A restored manual selection for a still-future payslip falls back to
   compute (`applyBpMode('compute')`, the persisted state healed by `_saveBpState`). A prior/paid award
   keeps manual enabled and as default.

Voice: the amount-source questions read "Where should this figure / the ⟨year⟩
estimate come from?" with second-person option labels ("your hours", "your payslip") — never
"we"/"my".

**The STORY leads the back-pay card** ("lead with the story, not the controls"). `calcBackPay`
rewrites the `#bpAwardScope` strip on EVERY exit path via the pure `bpStoryHtml()` (exported,
unit-tested in `paycalc-backpay.test.mjs`; its doc comment lists the states). **Do not re-add
a static explainer above the story**: the controls below are the mechanics, not the message.

**Four parts, as the premium card** (Release 2, 19 Dec 2026): the story (no £ — the paid-in payslip "is not one of
the backdated months"); the tile ("£X roughly", or the typed figure); the radios and "Breakdown by payslip", whose
first row "counts the N days from 1 April" (`awardWindowDays`, the count the £ is scaled by — the estimate's method,
not payroll's); and manual mode's `bpManualAmt` (blob, switch and default unchanged) with "add together every
back-pay line" and the ESTIMATE kept beside it (`paycalc-backpay-ledger.js`). That estimate is `accrueAwardWindow`,
the one accrual `calcBackPay` prices with (invariant 14) — "—" without a usable rate pair; the typed figure is still
the lump the tick adds. `calcBackPay` returns `state` (`BpCardState`) and `missing` on every path; `_bp` keeps both.

**Back-pay estimate is AUTOMATIC, inclusion is OPT-IN (owner decision).** At init and on every period change `syncBackPayForViewedYear()` calls
`restoreBpState()`: **true** (a same-year saved blob exists — even all-blank, which is a deliberate
clear that must stick) → recompute the saved figures; **false** → `refreshBackPayCard()` computes
the DEFAULT estimate with the card closed; **'unread'** → the page's unread state. **The lump only JOINS take-home when the member ticks "Add
this lump sum to this payslip's take-home estimate" (`#bpIncludeTick`, in the paid-in wrap) — OFF by
default (owner, Jul 2026).** The tick is persisted in the bp blob (`inc`) and returned by
`calcBackPay` as `bpIncluded`; `takeHomeInputs` (`paycalc-calc.js`) gates the gross addition
(`bpThisPeriod`) on it, and on the paid-in payslip being the one on screen — the HPP tick likewise
gates `hppForPeriod`. Both rules are CALLED by `paycalc-money-banner.test.mjs` (contracts 1 and 3),
which also holds `calculate()` to handing the banners those same two sums.
- **The gate is guarded by the RENDERED £, paired with the banner sentence** (`e2e/paycalc-backpay.spec.js` →
  "the back-pay lump joins take-home ONLY when the tick is on", and its Holiday Pay Premium twin):
  `paycalc-money-banner.test.mjs` pins the words against the `included` flag it is handed, so only a
  browser can catch an arithmetic gate that has stopped reading the same flag — the figure gaining the
  lump while the banner beneath it still reads "not added to this estimate".
- **The lump is deliberately NOT added into the HPP estimate** (invariant 5; the double count is
  argued in `calcHPP`'s header, `paycalc-hpp.js`): every period is priced at its SETTLED rate
  (`settledRateFor`, each payslip at its own grade's — invariant 17), which already includes the award
  uplift. Whether Chiltern pays one combined HPP or a separate HPP on the lump, the TOTAL is every
  period's variable pay at the new rate × 7.69%. `calcHPP()` takes no back-pay argument, and `calcBackPay`
  no longer returns the lump's premium share at all (16 Dec 2026), so nothing can thread it in. Do not re-thread back pay into HPP without switching the
  whole-year pricing to period-aware rates — rejected, because it made the estimate shift with the
  viewed period.
- **London Allowance does NOT accrue HPP** (invariant 6, owner-confirmed): the back-pay lump still
  pays London arrears (in `backPay`), but `_accrueBackPayPeriod`'s `varPay` (the HPP-accruing portion)
  excludes London too.
- **The result banner on the paid-in period** — ticked "✓ Includes [estimated] back pay lump sum of
  £X", unticked "ℹ️ … could land on this payslip — not added to this estimate" ("will land" once the
  award is confirmed, "is on this payslip" once that payslip may be in hand) — keeps the estimate
  discoverable without inflating anyone's figure uninvited.
  Its words, its three states and the rule that "Includes" only ever describes a sum in the figure
  are `paycalc-money-banner.js`'s header. The second line (`.bp-banner-note`, owner request Jul
  2026): "For the best estimate, fill in your hours on each payslip back to 1 April <award year>." —
  none for a lump typed from the payslip, and none once the card names no payslip missing hours (C11,
  `bpState().missing`). Every surface labels an unconfirmed award via
  `_bpIsEstimate`; once confirmed the same flow computes the REAL lump with plain labels — still
  opt-in.

## The mid-year rate step in the main calculator

**The main calculator honours the mid-year rate step too** — `getRateForPeriod` (`paycalc-calc.js`;
its doc comment says why and when it returns the settled rate) returns `AWARD_RATES[grade][ty].pre` for
a period whose `payday < from`, mirroring `getLondonAllowanceForPeriod`. `updateRateForPeriod(ty, p)` loads this period-aware rate into the
**read-only** `hourlyRate` field, labelled "· pre-rise rate", "· post-rise rate" (a pre-award period
whose earlier rate is not on record, or a past year's rate after its rise), "· current rate" or "· no rate", with a plain-language `#rateStepNote`
explaining the step; `calculate()` asks `periodRate` for the same figure, unrounded, so a
pre-24-Oct-2025 CEA period computes at £20.06 and matches the real payslip.
- **The hourly rate is FIXED BY GRADE and never user-editable or stored** (owner: "those should be
  fixed to the role"; invariant 8). `settledRate(grade, ty)` derives it purely from
  `AWARD_RATES`/`GRADES` (no localStorage), and `saveSettings` persists no rate. **Grade, Tax Code and
  Pension remain the editable settings.**
- **The pension steps are modelled the same way:** `PENSION_STEPS` in `paycalc-calc.js` (newest-first,
  null-from floor; walked by `getPensionForPeriod`) — the figures are in "Current rates", at the top of `PAYCALC_REFERENCE.md`.
  `readFormData` stores `null` for a pension equal to the period default, so touched periods keep
  self-healing (`paycalc-pension.js` header).

## The back-pay assembly — three rules

`calcBackPay` is DOM-driven — verify RENDERING changes with a screenshot — but **its three figure
decisions live in `paycalc-backpay-state.js` and are unit-tested**, because every recorded defect in
this family sat in the assembly rather than the accrual (the five are listed in that module's
header). Three rules to keep:

- **`bpFieldWrites` returns an entry for EVERY field in `BP_FIELDS`.** One pass, one schema — two
  hand-written lists that have to agree (a clear loop, then the sets) are how one year's old rate leaks
  into another's box.
- **The lock decision never reads a box's contents, and a locked box is WRITTEN with its recorded
  figure.** A lock keyed on contents freezes a half-typed fragment, or a stale restored value behind a
  padlock, which reads to the member as the app confirming it.
- **`resolvePaidInPeriod` must not return 0 while any candidate exists.** The ladder's ORDER is a
  judgement (a decided award derives and ignores what was saved, because a saved value can pin the lump
  to a payslip the award has moved off); never-zero is the safety property — and it holds in
  `restoreBpState` too, including a decided award whose payday falls beyond the generated period list.
