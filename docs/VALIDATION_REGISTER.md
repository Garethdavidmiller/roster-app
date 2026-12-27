# VALIDATION_REGISTER.md — claims the app makes that have not been checked

*Not version-stamped; not a runtime asset.*

**This is not a to-do list and it is not a roadmap.** Every row is something the app already tells staff, computed from an
assumption nobody has yet checked against reality. The work is *looking at one document* and either confirming a number or
correcting it.

**This is the authoritative register of unverified claims. Cite a row by its ID — `VAL-PAY-003` — rather than re-explaining
the uncertainty somewhere else.** A restated uncertainty can be closed in one file and left open in another.

| Register | Question it answers |
|---|---|
| `MAINTENANCE_CALENDAR.md` | What must happen **by a date**, whether or not anyone plans it |
| `VALIDATION_REGISTER.md` (this file) | What the app **already asserts** on evidence nobody has verified |
| `ARCHITECTURE.md` → §3 | Where **deployed** differs from **documented target** (`EXC-*`) |
| `ROADMAP.md` | What we might **build** |

**A `VAL` row is not an `EXC` row.** An `EXC` is a gap everyone can see between what is deployed and what is intended. A `VAL`
is a state everyone believes is *correct*; the risk is that it is quietly wrong and nothing will ever say so.

`GUIDE_SOURCES.md` is the same discipline applied to the guides. **Guide claims are not repeated here**; the two guide rows
below point at it.

---

## How to read a row

**Cost if wrong** decides the order: a wrong figure that looks right is what causes harm, because it is believed.

**Settled by** names the single artefact that would close it. A row without one is research, and belongs in `ROADMAP.md`.

**The ID is stable and is never reused.** A closed row keeps its ID and moves to *Closed* at the bottom; a new row takes the
next number in its family, never a gap left by a closure. Families are `PAY` · `GUIDE` · `AUTH` · `AL`.
`doc-parity.test.mjs` fails if any document cites an ID that does not exist here, or if an ID is declared twice.

---

## Money

| ID | Claim | Settled by | Cost if wrong | Where it lives |
|---|---|---|---|---|
| **VAL-PAY-003** | **Pension £156.29 from the 1 Aug 2025 payslip.** The only step in `PENSION_STEPS` **derived from PAYSLIP_ACTUALS totals** rather than read off a payslip line. | The `Smart RPS CR Scheme` line on the **1 Aug 2025 payslip** | Small and bounded — one period's default, self-healing on any period the member has touched. | `paycalc-calc.js` (`PENSION_STEPS`) |
| **VAL-PAY-004** | **CES has no 2025/26 `pre` rate on record.** Deliberately absent rather than guessed, so the box stays editable and compute-mode can be finished by hand. | Any **CES payslip from before 24 Oct 2025** | None today — the app declines to state it, which is the correct behaviour: the back-pay box stays blank, and the main calculator labels those periods "post-rise rate" with a note that the earlier rate is not on record. It is here so the blank is not later "fixed" with an inferred number | `paycalc-calc.js` (`AWARD_RATES`) |
| **VAL-PAY-005** | **A payslip across a change of grade is paid by its days.** 7 days as a CEA and 21 as a CES is priced at £22.3225 an hour — 140 contracted hours £3,125.15, exactly 35 at £21.49 and 105 at £22.60 (at £21.486, £22.3215 and £3,125.01). An owner decision (13 Nov 2026), not read off a payslip. Premium hours on that payslip are priced the same way, an estimate: nothing records which side of the change a Saturday fell on. | The **18 Dec 2026 payslip** of the member whose grade changed on 22 Nov 2026 — its basic-pay lines | One payslip per promotion, and visible: the line under its rate says how it was priced. If payroll pays the whole payslip at one grade, the estimate is out by the difference between the rates on the days the other side of the change | `paycalc-grade.js` (`byDays`) · `paycalc-settings.js` (`periodRate`) |
| **VAL-PAY-006** | **A payroll working a code the normal way lands within £2 of this calculator's working of it, for every code.** The Year to Date fit check refuses figures more than £2 over or under (owner, 15 Nov 2026; both directions from 21 Nov 2026). Measured on 1257L only: twelve real payslips land to the penny (VAL-PAY-011). K codes (worked to HMRC's routines since 26 Dec 2026, the 9 with them), Scottish codes and M/N/T codes have no payslip on record. | A real payslip on any other code, its Year to Date Tax Paid set against `computeTax`'s working of that code by the same payslip | Visible and small: such a member's Year to Date figures are not used, the Income Tax line says why and shows both figures, and the standard method stands in — close to the cumulative one on steady pay | `paycalc-calc.js` (`YTD_FIT_TOLERANCE`, `computeTax`) |
| **VAL-PAY-007** | **A CES member's default pension is the CEA figure.** `PENSION_STEPS` is one table for both grades, and every step in it was read off CEA payslips: no CES payslip's pension line is on record. The contribution is a proportion of pensionable pay (VAL-PAY-002), so a CES member's is probably a little higher — around £8 a payslip at the 2026/27 rates, if it scales with the hourly rate. Kept as the default rather than left blank (18 Nov 2026): no figure at all would leave the estimate far further out. | The `Smart RPS CR Scheme` line on any **CES payslip**, set against the table's figure for the same payday | Visible and small: on a payslip worked as a CES, the line under the pension box says the figure is the CEA one and asks for the payslip's own, which is then kept for that payslip. Left as it is, a CES take-home runs a few pounds high | `paycalc-calc.js` (`GRADES`, `PENSION_STEPS`) · `paycalc-pension-setting.js` (`getPensionDefault`, `applyPensionOptOutUI`) |
| **VAL-PAY-010** | **A joiner who starts on a day other than a Monday is paid for the working days left in the four weeks.** A Tuesday start in week one prices 27 of 28 days, a Wednesday start 26 of 28: the Monday rule, carried to other weekdays, and the joiner notice prints the same count. Only a Monday start has been read off a payslip. The owner was asked (22 Dec 2026): not right now. | The **first payslip of a member who joined mid-week** (three did in 2026) | About a day's basic pay on one payslip, the joiner's first, and the pension default that follows it | `paycalc-calc.js` (`calcProRateFactor`, `proRateDays`, whose comment cites this row); `paycalc-roster-hint.js` (`updateJoinerNotice`) |
| **VAL-PAY-013** | **A CES is paid the printed £22.60 an hour in 2026/27.** CEA payslips PRINT £21.49 and PAY £21.486 (VAL-PAY-012), because the award is 3.6% of the old rate. The same sum for a CES is about £22.595. | The hours and pounds on any **CES payslip** paid since 28 Aug 2026: pounds ÷ hours ÷ the line's own multiple | At most about 70p of basic pay a payslip | `paycalc-calc.js` (`AWARD_RATES`) |
| **VAL-PAY-014** | **Annual leave on a rostered Saturday or bank holiday is paid at the basic rate, without the extra quarter.** Leave has no line of its own: it is inside `Basic Pay` (owner, 27 Dec 2026, who suspects the basic rate because the shift was not worked). It fits the Holiday Pay Premium, which counts that quarter as pay leave missed; nobody has read it off a payslip. | A **payslip covering a rostered Saturday on leave**: the hours on its higher-rate line | About £43 before tax for each eight-hour Saturday on leave: too little, if payroll does pay the quarter | `paycalc-roster-suggestions.js` (`pricedAs`) |

---

## Operational claims

| ID | Claim | Settled by | Cost if wrong | Where it lives |
|---|---|---|---|---|
| **VAL-GUIDE-001** | **Two Rangers & Rovers claims where the publisher contradicts itself.** Not a gap in our reading — re-reading cannot settle either. Marked per-claim on the page. | **Chiltern retail guidance**, not National Rail | A staff member accepts or refuses a ticket at the gateline on our word | `GUIDE_SOURCES.md` (`rr-*` rows) — **not restated here** |
| **VAL-GUIDE-002** | **The FIP Kosovo caveat** — RSTL cannot verify whether Srbija Voz FIP facilities are still available at Elez Han — carried unresolved rather than decided either way. | RST or the operator, at the **Mar 2027** review (`fip-kosovo`; re-read at source 10 Nov 2026, still unverifiable) | A member is turned away abroad holding a document we said would work | `GUIDE_SOURCES.md` (`fip-*` rows) — **not restated here** |

---

## Design claims with no numbers behind them

| ID | Claim | Settled by | Cost if wrong | Where it lives |
|---|---|---|---|---|
| **VAL-AUTH-001** | **Track E's decision gate.** The design is sound and the measurement that would decide it has never been taken. | The measurement described in that plan (Track E → "What to measure — and pre-register") | The decision gets taken on intuition, and it decides whether E3–E5 are built | `SECURITY_RELEASE_PLAN.md` → E3 |

---

## Closed

One line each; the evidence is in git.

| ID | Claim | Outcome |
|---|---|---|
| **VAL-GUIDE-002** (Irish Sea half) | The FIP Irish Sea coupon question | **Resolved at source** — nil coupons, FIP Card 50% only (`fip-stena-irish-sea`). The Kosovo half stays open above |
| **VAL-AUTH-002** | The offline design (E4): the local cache serves reads the rules would deny | **Confirmed**, 28 Aug 2026 (`git show 01ec1a5be2:experiments/firestore-offline-proof/README.md`) |
| **VAL-AUTH-003** | The Calendar viewer dies with the browser session | **Disproved**, then fixed: it survived in IndexedDB (`git show 01ec1a5be2:experiments/viewer-persistence-proof/README.md`; `CALENDAR_DATA.md` 12) |
| **VAL-AUTH-004** | The local Firestore cache respects the security rules | **Disproved.** A cache hit never consults a rule, which is why the Calendar refuses the read at source (the first proof above) |
| **VAL-AUTH-005** | A correct PIN mints a viewer token | **Confirmed in production**; the cause of its failure was an IAM grant no test can see (`RECOVERY_RUNBOOK.md` → project facts). The PIN is retired |
| **VAL-AUTH-006** | The Calendar's start wall is one `accounts:lookup` round trip | **Confirmed on live staff devices**, 12 Sep 2026 (`git show e2a33b139:docs/archive/LATENCY.md` → *THE FULL-MONTH READ*; `LATENCY.md` → *THE CLOSING READ*) |
| **VAL-PAY-001** | The back-pay accrual reproduces the real lump | **Disproved, then fixed** (26 Aug 2026; verified on the card by the owner, 27 Aug): the year's first period is mostly March's work, and `awardWindowFactor` scales it. `docs/PAYCALC_BACKPAY.md` → "THE FIRST PERIOD IS A FRACTION" |
| **VAL-PAY-002** | The 2026/27 award steps on the 28 Aug 2026 payslip — rate and London together | **Confirmed** (26 Aug 2026). The pension stepped on the same payslip, because the contribution is a proportion of pensionable pay. `docs/PAYCALC_REFERENCE.md` → Current rates |
| **VAL-PAY-011** | With Year to Date figures, a code's tax-free pay is ((number × 10) + 9) ÷ 13 a payslip | **Disproved, then fixed** (27 Dec 2026). HMRC grants it by the WEEK (4.3.1), each rounded up to the penny: that way the tax on twelve real payslips, Feb to Dec 2026, is right to the penny; the old way took 40p too much on four of them. The one-payslip estimate still leaves the 9 out: 10 of the 12 to the penny without it, 9 with it |
| **VAL-PAY-012** | A CEA's 2026/27 rate is £21.49 an hour | **Disproved, then fixed** (27 Dec 2026). £21.49 is how the payslip PRINTS it. Its own hours and pounds come to £21.486 on every payslip since the award, so £21.49 was 77p to £1 too much a payslip; at £21.486 the pay lines together are within 6p. The year before, £20.74 is exact |
| **VAL-PAY-008** | A four-weekly student loan threshold is the annual figure ÷ 13, floored to the penny | **Confirmed at source** (24 Dec 2026): HMRC, "Collection of student loans from 6 April 2026", 3 — the annual threshold ÷ the number of periods, rounded down to the penny. National Insurance is worked another way: `niLimit` (`paycalc-calc.js`) |
| **VAL-PAY-009** | BR, D0, D1 and the Scottish D codes are taxed on pay to the penny | **Disproved at source, then fixed** (24 Dec 2026): HMRC, "PAYE tax table routines" v24.0, 5.4 and 6.4 round the pay down to the pound first |
| **VAL-AL-001** | AL recorded over a voluntary RDW consumes zero entitlement | **Confirmed by the owner**, 26 Aug 2026; extended 10 Nov 2026 to an Other day or a Spare turn on a rest day ("Free, like plain RDW"). Only a recorded swap (`shift`) costs a day: `isContractedWorkOverride(ov, baseShift)` |
