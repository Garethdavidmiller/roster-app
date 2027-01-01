// @ts-check
// paycalc-calc.js — Pay Calculator core maths: pure functions only (no DOM, no Firebase, no browser globals).

export const P_YR = 13; // 13 four-weekly pay periods per year

// Pay-rate multipliers, so a rate is never a literal at a call site.
export const RATE_125 = 1.25;
export const RATE_150 = 1.50;
export const RATE_300 = 3.00;

// ── Tax year definitions ── "Tax year" = payday falls in that Apr–Mar window.
// `first`/`last` are INTERNAL num offsets from the anchor (internal num 48 = 13 Feb 2026), NOT payslip period
// numbers: use payslipPeriodNum() (paycalc-periods.js) for labels. Each year prints P4 → P52.
/** @type {Array<{ label: string, first: number, last: number, hppPaidJan: number, londonAllow: number, londonAllowPre?: number, londonAllowFrom?: Date, rateUnconfirmed?: boolean }>} */
export const TAX_YEARS = [
  { label: '2025/26', first: -11, last:  1, hppPaidJan: 2027,
    londonAllow: 276.16, londonAllowPre: 267.08, londonAllowFrom: new Date(2025, 9, 24) },
  { label: '2026/27', first:   2, last: 14, hppPaidJan: 2028,
    londonAllow: 286.10, londonAllowPre: 276.16, londonAllowFrom: new Date(2026, 7, 28) }, // 3.6% RMT award, rate and London together
  // No 2027 award yet: priced at the settled rate and allowance, which the Settings card says.
  { label: '2027/28', first:  15, last: 27, hppPaidJan: 2029, londonAllow: 286.10 },
  // Add a tax year WITHOUT rateUnconfirmed (docs/MAINTENANCE_CALENDAR.md). Once the NEXT award is ANNOUNCED set it
  // true until its payslip lands, then set the londonAllow fields and AWARD_RATES.rate, and drop the flag.
];
/** One `TAX_YEARS` entry. @typedef {typeof TAX_YEARS[number]} TaxYear */

// ── Tax & NI thresholds by tax year ── Annual figures ÷ 13 give 4-weekly amounts. PA and bands are frozen until
// April 2031; 2026/27 confirmed against GOV.UK's employers tables.
export const TAX_BY_YEAR = {
  '2025/26': { pa: 12570/P_YR, b: 50270/P_YR, h: 125140/P_YR, r20:0.20, r40:0.40, r45:0.45 },
  '2026/27': { pa: 12570/P_YR, b: 50270/P_YR, h: 125140/P_YR, r20:0.20, r40:0.40, r45:0.45 }, // confirmed frozen
  // GOV.UK, Budget 2026 → Annex A: rates and allowances (read 23 Dec 2026)
  '2027/28': { pa: 12570/P_YR, b: 50270/P_YR, h: 125140/P_YR, r20:0.20, r40:0.40, r45:0.45 },
};

/** A National Insurance limit for a four-weekly payslip, by HMRC's rule: the ANNUAL figure ÷ 52 × 4, rounded UP to the
 *  whole pound. Never four of the weekly limits, which is £1 more and which no payslip uses. HMRC, "NICs guidance for
 *  software developers", 5.2 and its table of earnings limits (£967 and £3,867). @param {number} annual */
const niLimit = annual => Math.ceil(annual / P_YR);
export const NI_BY_YEAR = {
  '2025/26': { pt: niLimit(12570), uel: niLimit(50270), r8:0.08, r2:0.02 },
  '2026/27': { pt: niLimit(12570), uel: niLimit(50270), r8:0.08, r2:0.02 }, // confirmed unchanged
  '2027/28': { pt: niLimit(12570), uel: niLimit(50270), r8:0.08, r2:0.02 }, // the same Annex A
};

// ── A STAND-IN ── A figure not published yet is LAST YEAR'S, marked `standsIn` with its year, and the estimate says so
// on the row it priced (`standInNote`, paycalc-breakdown.js): never a silent guess (invariant 1). When the official
// figure is out, write it and drop the mark (docs/MAINTENANCE_CALENDAR.md).

// Student loan thresholds by tax year — HMRC publishes these each April.
export const SL_BY_YEAR = {
  '2025/26': {
    // Confirmed against GOV.UK "Repaying your student loan" / SL3 2025-26 tables.
    plan1:   { t: 26065/P_YR, r: 0.09 },
    plan2:   { t: 28470/P_YR, r: 0.09 },
    plan4:   { t: 32745/P_YR, r: 0.09 }, // Scotland
    // Plan 5 is NOT repayable in 2025/26 (repayments begin 6 Apr 2026), so it is deliberately absent: computeSL
    // returns 0.
    postgrad:{ t: 21000/P_YR, r: 0.06 },
  },
  // Confirmed against the final HMRC SL3 2026-27 deduction tables. Uprated annually: re-verify each April.
  '2026/27': {
    plan1:   { t: 26900/P_YR, r: 0.09 },
    plan2:   { t: 29385/P_YR, r: 0.09 },
    plan4:   { t: 33795/P_YR, r: 0.09 }, // Scotland
    plan5:   { t: 25000/P_YR, r: 0.09 },
    postgrad:{ t: 21000/P_YR, r: 0.06 },
  },
  // GOV.UK, the Department for Education's announcements of 10 Aug 2026 (Plan 1) and 12 Nov 2026 (the rest); check
  // against the SL3 2027-28 tables when they are out.
  '2027/28': {
    plan1:   { t: 28005/P_YR, r: 0.09 },
    plan2:   { t: 29385/P_YR, r: 0.09 },
    plan4:   { t: 33795/P_YR, r: 0.09, standsIn: '2026/27' }, // Scotland: not published
    plan5:   { t: 26025/P_YR, r: 0.09 },
    postgrad:{ t: 21000/P_YR, r: 0.06 },
  },
};

// Scottish income tax (Holyrood-set; the PA is Westminster's). Bands are per-period TAXABLE tops, as HMRC's "Rates and
// thresholds for employers" tables print them, divided by P_YR.
//
// THE ADVANCED TOP IS £125,140 OF TAXABLE PAY, NOT £125,140 − £12,570: by then the allowance is withdrawn, so HMRC puts
// 48% above £125,140 of TAXABLE pay whatever the code. Less the allowance, S0T and SK would reach 48% too early.
export const SCOTTISH_TAX_BY_YEAR = {
  // GOV.UK, Rates and thresholds for employers 2025 to 2026.
  '2025/26': { pa: 12570/P_YR, bands: [
    { top:  2827/P_YR, rate: 0.19 }, // Starter      19%  £1–£2,827 of taxable pay
    { top: 14921/P_YR, rate: 0.20 }, // Basic        20%  £2,828–£14,921
    { top: 31092/P_YR, rate: 0.21 }, // Intermediate 21%  £14,922–£31,092
    { top: 62430/P_YR, rate: 0.42 }, // Higher       42%  £31,093–£62,430
    { top:125140/P_YR, rate: 0.45 }, // Advanced     45%  £62,431–£125,140
    { top: Infinity,   rate: 0.48 }, // Top          48%  above £125,140
  ]},
  // GOV.UK, Rates and thresholds for employers 2026 to 2027. Set annually by the Scottish Budget (NOT the Westminster
  // freeze): re-verify every year.
  '2026/27': { pa: 12570/P_YR, bands: [
    { top:  3967/P_YR, rate: 0.19 }, // Starter      19%  £1–£3,967 of taxable pay
    { top: 16956/P_YR, rate: 0.20 }, // Basic        20%  £3,968–£16,956
    { top: 31092/P_YR, rate: 0.21 }, // Intermediate 21%  £16,957–£31,092
    { top: 62430/P_YR, rate: 0.42 }, // Higher       42%  £31,093–£62,430
    { top:125140/P_YR, rate: 0.45 }, // Advanced     45%  £62,431–£125,140
    { top: Infinity,   rate: 0.48 }, // Top          48%  above £125,140
  ]},
  // The Scottish Budget sets these in February 2027; 2026/27's until then.
  get '2027/28'() { return { ...this['2026/27'], standsIn: '2026/27' }; },
};

// ── Pension (Smart RPS CR Scheme) default per payslip era ── Newest first; each entry applies to paydays ON/AFTER its
// `from` (null is the floor). Payslip-confirmed for CEA; a CES payslip takes this table as a STAND-IN, probably a
// little low (VAL-PAY-007), and the screen says so beside every CES pension box. Once a CES line is read, CES gets its
// own steps, weighted by days across a promotion as `periodRate` weights the rate.
//
// ⚠️ A PAY AWARD MOVES THIS TOO: the contribution is a proportion of pensionable pay. With every new award, read the
// "Smart RPS CR Scheme" lines off the award payslip AND the one before, and add the steps (MAINTENANCE_CALENDAR.md).
//
// THE STEP CAN BEGIN INSIDE A PAYSLIP: the 31 Jul 2026 one prints TWO lines, so it has a step of its own, their TOTAL.
//
//  £151.86  payslip-confirmed (P24 as printed; the 3.6% award payslip)
//  £150.74  payslip-confirmed: £113.90 + £36.84, the split period (P20)
//  £147.36  payslip-confirmed (P8 as printed; to the 3 Jul 2026 payslip)
//  £154.77  payslip-confirmed (and on every payslip to 10 Apr 2026)
//  £156.29  DERIVED from PAYSLIP_ACTUALS totals, not read from a payslip; correct it if that line is ever read
//  £160.78  payslip-confirmed (9 May 2025); up to the 4 Jul 2025 payslip
/** @type {Array<{ from: Date|null, amount: number }>} */
export const PENSION_STEPS = [
  { from: new Date(2026, 7, 28), amount: 151.86 },
  { from: new Date(2026, 6, 31), amount: 150.74 },
  { from: new Date(2026, 4, 8),  amount: 147.36 },
  { from: new Date(2025, 7, 29), amount: 154.77 },
  { from: new Date(2025, 7, 1),  amount: 156.29 },
  { from: null,                  amount: 160.78 },
];

// ── Annual pay-award rates by grade + tax year ── The authoritative record, so back pay can compute ANY year:
//   `rate` = the settled rate for that tax year (null while an award is unconfirmed).
//   `pre`  = the rate paid BEFORE that year's award. null = not on record (manual).
// CEA 2024/25 is payslip-confirmed ("Basic Pay @20.06"). Each April: set that year's `rate` and add the next year with
// `pre` = this rate. The DATE an award was applied is NOT stored here: `londonAllowFrom` is its single source.
/** @type {Record<string, Record<string, { rate: number|null, pre: number|null }>>} */
export const AWARD_RATES = {
  cea: {
    '2025/26': { rate: 20.74, pre: 20.06 },
    '2026/27': { rate: 21.486, pre: 20.74 },   // printed as 21.49, paid at 21.486: every line of four real payslips (VAL-PAY-012)
  },
  ces: {
    '2025/26': { rate: 21.81, pre: null },  // 2024/25 CES rate not on record
    '2026/27': { rate: 22.60, pre: 21.81 },
  },
};

/**
 * The newest SETTLED rate on record for a grade: an unconfirmed year holds null, so the prior year's stands.
 * @param {string} grade @returns {number}
 */
function newestSettledRate(grade) {
  const byYear = AWARD_RATES[grade];
  const label = Object.keys(byYear).sort().reverse().find(y => byYear[y].rate != null);
  return /** @type {number} */ (byYear[/** @type {string} */ (label)].rate);
}

// Grade contractual data. `rate` and `pension` are DERIVED from the newest settled record, so neither can drift from it
// and an award needs no edit here. `rate` is only the default where AWARD_RATES has no settled rate (settledRate).
/** @type {Record<string, any>} */
export const GRADES = {
  cea: { rate: newestSettledRate('cea'), contr: 140, pension: PENSION_STEPS[0].amount },
  ces: { rate: newestSettledRate('ces'), contr: 140, pension: PENSION_STEPS[0].amount },
};

/**
 * The pay-award rates for a grade and tax year, or null. An unknown grade is null too, never CEA's rates in another
 * grade's place (invariant 13).
 * @param {string} grade    - 'cea' | 'ces'
 * @param {string} tyLabel  - e.g. '2025/26'
 * @returns {{ rate: number|null, pre: number|null } | null}
 */
export function awardRatesFor(grade, tyLabel) {
  const g = Object.hasOwn(AWARD_RATES, grade) ? AWARD_RATES[grade] : null;
  return (g && Object.hasOwn(g, tyLabel) ? g[tyLabel] : null) || null;
}

/**
 * The date a tax year's award was APPLIED (the lump's payslip); null when the year has no mid-year step.
 * INVARIANT: any year with an AWARD_RATES `pre` must have a londonAllowFrom.
 * @param {string} tyLabel
 * @returns {Date|null}
 */
export function awardFromForYear(tyLabel) {
  const ty = TAX_YEARS.find(t => t.label === tyLabel);
  return ty?.londonAllowFrom || null;
}

/**
 * True if `p` was paid BEFORE its tax year's award was applied. The single predicate behind getRateForPeriod and
 * periodRate.
 * @param {{ payday: Date }} p
 * @param {string} grade
 * @param {string} tyLabel
 * @returns {boolean}
 */
export function isPreAwardPeriod(p, grade, tyLabel) {
  const a    = awardRatesFor(grade, tyLabel);
  const from = awardFromForYear(tyLabel);
  return !!(a && a.pre != null && from && p.payday < from);
}

/**
 * The hourly rate for a period, honouring a MID-YEAR award step. No recorded `pre`, or a pending award → the settled
 * rate.
 * @param {{ payday: Date }} p        - the period
 * @param {string} grade              - 'cea' | 'ces'
 * @param {string} tyLabel            - e.g. '2025/26'
 * @param {number} settledRate        - the year's settled rate for the grade
 * @returns {number}
 */
export function getRateForPeriod(p, grade, tyLabel, settledRate) {
  return isPreAwardPeriod(p, grade, tyLabel) ? /** @type {number} */ (awardRatesFor(grade, tyLabel)?.pre) : settledRate;
}

// HPP formula confirmed by Chiltern payroll: (Gross − Basic) × 4/52
export const HPP_FRACTION = 4 / 52;
/** HPP_FRACTION as the words print it ("7.69%"): the ONE source for every sentence that states the rate. */
export const HPP_PERCENT = `${(HPP_FRACTION * 100).toFixed(2)}%`;

// ── TO THE PENNY, WHERE EACH FIGURE IS WORKED OUT ── Payroll rounds each deduction by a statutory rule, so the engine
// does too, and the take-home is the shown rows' difference (`pricePayslip`): rounding only at display lets them differ
// by a penny. Each helper first clears floating-point dust (58 × 0.08 is 58.000000000000004).
const _clean = (/** @type {number} */ x) => Math.round(x * 1e9) / 1e9;
/** Income tax, rounded DOWN to the penny (HMRC's PAYE tax-table routines). @param {number} x */
const taxPennies = x => Math.floor(_clean(x) * 100 + 1e-6) / 100;
/**
 * National Insurance to the penny — SS (Contributions) Regs 2001, reg 12(1)(b), by HMRC's payroll specification: third
 * decimal 5 or less rounds down, 6 or more up.
 *  @param {number} x
 */
const niPennies = x => {
  const tenths = Math.floor(_clean(x) * 1000 + 1e-6);   // tenths of a penny, the rest disregarded
  return (tenths % 10 >= 6 ? Math.floor(tenths / 10) + 1 : Math.floor(tenths / 10)) / 100;
};
/** A figure to the penny exactly as `fmt` prints it: the same `toFixed(2)`, so a row and the arithmetic under it
 *  cannot round apart. @param {number} x */
export const shownPennies = x => Number(x.toFixed(2));
/**
 * Down to the WHOLE POUND: HMRC floors taxable pay before the bands, and a student loan deduction. Not a bare
 * `Math.floor`: that loses £1 on a whole pound stored a hair below it (4169.23 − 2069.23 is 2099.9999999999995).
 * @param {number} x
 */
const floorPounds = x => Math.floor(_clean(x) + 1e-9);

/**
 * Apply progressive tax bands to a taxable amount.
 * @param {number} taxable - Already after personal allowance.
 * @param {Array<{top: number, rate: number}>} bands
 * @param {number} [scale=1] - Multiply all band tops (for cumulative PAYE: pass period N).
 * @returns {number}
 */
export function calcBandedTax(taxable, bands, scale = 1) {
  let tax = 0, prev = 0;
  for (const band of bands) {
    if (taxable <= prev) break;
    const top   = band.top === Infinity ? Infinity : band.top * scale;
    const slice = Math.min(taxable, top) - prev;
    tax += slice * band.rate;
    prev = top;
  }
  return tax;
}

/**
 * The internal payslip number of the anchor payday (13 Feb 2026). A tax year's `first`/`last` speak in OFFSETS from it;
 * a period's `num` and every saved key speak in payslip numbers. Cross between them only through the helpers below: a
 * missed `48 +` is silent, as the comparison is simply always false.
 */
const ANCHOR_PNUM = 48;
/** A payslip number as an offset from the anchor. @param {number} pNum */
export const offsetOf = pNum => pNum - ANCHOR_PNUM;
/** The payslip number at an offset from the anchor. @param {number} offset */
export const pNumAt = offset => ANCHOR_PNUM + offset;
/** A tax year's first payslip number. @param {{ first: number }} ty */
export const firstPNumOf = ty => pNumAt(ty.first);
/** A tax year's last payslip number. @param {{ last: number }} ty */
export const lastPNumOf = ty => pNumAt(ty.last);

/**
 * The TAX_YEARS entry containing the offset; outside the table the NEAREST year, so a missed rollover never prices a
 * payslip two years back.
 * @param {number} offset - Period number relative to P48 anchor.
 */
export function getTaxYearForOffset(offset) {
  const found = TAX_YEARS.find(ty => offset >= ty.first && offset <= ty.last);
  if (found) return found;
  return offset > TAX_YEARS[TAX_YEARS.length - 1].last ? TAX_YEARS[TAX_YEARS.length - 1] : TAX_YEARS[0];
}

/**
 * The TAX_YEARS entry for a period (first entry for null).
 * @param {{ num: number } | null | undefined} p
 * @returns {typeof TAX_YEARS[number]}
 */
export function taxYearForPeriod(p) {
  return p ? getTaxYearForOffset(offsetOf(p.num)) : TAX_YEARS[0];
}

/**
 * A payslip's 1-based place in its tax year (HMRC's period number: April 1, March 13), and a quarter of the printed
 * number. One formula, so computeTax, the Year to Date card and the label cannot disagree.
 * @param {{ num: number }} p  a period from getPeriods()
 * @param {{ first: number }} ty  its tax year (taxYearForPeriod)
 * @returns {number}
 */
export function periodInTaxYear(p, ty) {
  return offsetOf(p.num) - ty.first + 1;
}

/**
 * Thresholds for a tax year; where a table has no row for it, that table's NEAREST year, with a warning, as
 * `getTaxYearForOffset` answers. London Allowance is per payslip, not here.
 * @param {string} yearLabel - e.g. '2025/26'
 * @returns {{ tax: any, scottishTax: any, ni: any, sl: any }}
 */
export function getThresholds(yearLabel) {
  const rowOf = (/** @type {string} */ name, /** @type {Record<string, any>} */ table) => {
    if (table[yearLabel]) return table[yearLabel];
    const years = Object.keys(table).sort();
    const near = yearLabel > years[years.length - 1] ? years[years.length - 1] : years[0];
    console.warn(`[PayCalc] No ${name} row for ${yearLabel} — using ${near}'s.`);
    return table[near];
  };
  return { tax: rowOf('TAX_BY_YEAR', TAX_BY_YEAR), scottishTax: rowOf('SCOTTISH_TAX_BY_YEAR', SCOTTISH_TAX_BY_YEAR),
    ni: rowOf('NI_BY_YEAR', NI_BY_YEAR), sl: rowOf('SL_BY_YEAR', SL_BY_YEAR) };
}

/**
 * The London Allowance for a pay period, honouring a mid-year award cut-over.
 * @param {{ payday: Date }} p
 * @param {{ londonAllow: number, londonAllowPre?: number, londonAllowFrom?: Date }} ty
 * @returns {number}
 */
export function getLondonAllowanceForPeriod(p, ty) {
  if (ty.londonAllowPre && ty.londonAllowFrom && p.payday < ty.londonAllowFrom) {
    return ty.londonAllowPre;
  }
  return ty.londonAllow;
}

/**
 * The pension default for a grade and payday: the first PENSION_STEPS era it has reached (both grades share the table).
 * @param {string} grade - 'cea' | 'ces'
 * @param {Date} payday  - Period payday
 * @returns {number} Full-period pension contribution £
 */
export function getPensionForPeriod(grade, payday) {
  for (const step of PENSION_STEPS) {
    if (step.from == null || payday >= step.from) return step.amount;
  }
  return (GRADES[grade] ?? GRADES.cea).pension;   // unreachable (null-from floor)
}

/**
 * The pro-ration factor for a member who joined mid-period.
 *
 * FORMULA INVARIANT — must not be broken:
 *   - periodCutoff is local noon; startDate must be local midnight, new Date(year, month-1, day). NEVER noon.
 *   - Math.round, never Math.floor: the 0.5-day offset resolves X.5 to X+1, ONE MORE than the calendar days start →
 *     cut-off inclusive (20 April → 2 May counts 14). That is what the one payslip on record paid, a MONDAY start
 *     (another weekday is not on record: VAL-PAY-010).
 *   - The difference is between WALL-CLOCK readings (`proRateDays`): a period holding the spring clock change is an
 *     hour short and would lose a joiner a day.
 *
 * Verified: joined 20 April 2026, 14/28 = 0.5; the 8 May 2026 payslip's London Allowance = £276.16 × 0.5 = £138.08.
 * @param {Date|null|undefined} startDate  - Member's start date (midnight local)
 * @param {Date} periodStart               - Period start Sunday (noon local)
 * @param {Date} periodCutoff              - Period cutoff Saturday (noon local)
 * @returns {number} 0–1 fraction (1 = full period, 0 = not yet started)
 */
export function calcProRateFactor(startDate, periodStart, periodCutoff) {
  if (!startDate || startDate <= periodStart) return 1;
  if (startDate > periodCutoff) return 0;
  const { daysEmployed, totalDays } = proRateDays(startDate, periodStart, periodCutoff);
  return daysEmployed / totalDays;
}

/**
 * The two day counts behind `calcProRateFactor`, shared with the joiner notice so words and factor cannot disagree.
 * @param {Date} startDate @param {Date} periodStart @param {Date} periodCutoff
 * @returns {{ daysEmployed: number, totalDays: number }}
 */
export function proRateDays(startDate, periodStart, periodCutoff) {
  const msPerDay = 86400000;
  /** Local wall-clock reading as a UTC instant, immune to the DST hour. @param {Date} d */
  const wall = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  return {
    daysEmployed: Math.round((wall(periodCutoff) - wall(startDate)) / msPerDay) + 1,
    totalDays:    Math.round((wall(periodCutoff) - wall(periodStart)) / msPerDay) + 1,
  };
}

/**
 * Cap Saturday and Bank Holiday hours against contracted hours, as the payslip does: Saturday fills contracted first,
 * Bank Holiday takes what remains, nonBhNorm is the rest. SINGLE SOURCE of the cap rule (gross, HPP and back pay).
 * @param {{ effContr: number, satHrs?: number, bhHrs?: number }} i
 * @returns {{ satCapped: number, normHrs: number, bhCapped: number, nonBhNorm: number }}
 */
export function capHours(i) {
  const satCapped = Math.min(i.satHrs || 0, i.effContr);
  const normHrs   = i.effContr - satCapped;
  const bhCapped  = Math.min(i.bhHrs || 0, normHrs);
  const nonBhNorm = normHrs - bhCapped;
  return { satCapped, normHrs, bhCapped, nonBhNorm };
}

/**
 * Gross pay and its named components. The caller must already have zeroed BH and Boxing Day hours for periods without
 * those days.
 * @param {object} i
 * @param {number} i.effContr  - Effective contracted hours (may be pro-rated for joiners)
 * @param {number} i.rate      - Hourly rate £
 * @param {number} i.satHrs    - Saturday hours (decimal)
 * @param {number} i.bhHrs     - Bank holiday rostered hours
 * @param {number} i.bhOtHrs   - Bank holiday RDW hours
 * @param {number} i.oHrs      - Overtime hours
 * @param {number} i.rHrs      - Rest day working hours
 * @param {number} i.sHrs      - Sunday hours
 * @param {number} i.bHrs      - Boxing Day hours
 * @param {number} i.peerDays  - Peer training days (each = 2h at 1×)
 * @param {number} i.otherAdj  - Other adjustment £ (may be negative)
 * @param {number} i.london    - London Allowance £
 * @returns {{ gross: number, satCapped: number, normHrs: number, bhCapped: number, nonBhNorm: number,
 *             gBasicNorm: number, gBasicSat: number, gBankHol: number, gBhOt: number, gOvertime: number,
 *             gRdw: number, gSunday: number, gBoxing: number, gPeer: number }}
 */
export function computeGross(i) {
  const r125 = i.rate * RATE_125, r150 = i.rate * RATE_150, r300 = i.rate * RATE_300;
  const { satCapped, normHrs, bhCapped, nonBhNorm } = capHours(i);

  const gBasicNorm = nonBhNorm  * i.rate;
  const gBasicSat  = satCapped  * r125;
  const gBankHol   = bhCapped   * r125;
  const gBhOt      = i.bhOtHrs  * r125;
  const gOvertime  = i.oHrs     * r125;
  const gRdw       = i.rHrs     * r125;
  const gSunday    = i.sHrs     * r150;
  const gBoxing    = i.bHrs     * r300;
  const gPeer      = i.peerDays * 2 * i.rate;
  const gross      = gBasicNorm + gBasicSat + gBankHol + gBhOt + gOvertime +
                     gRdw + gSunday + gBoxing + gPeer + i.london + i.otherAdj;
  return { gross, satCapped, normHrs, bhCapped, nonBhNorm,
           gBasicNorm, gBasicSat, gBankHol, gBhOt, gOvertime,
           gRdw, gSunday, gBoxing, gPeer };
}

/**
 * The hours a payslip COUNTS, from its boxes or its saved entries: bank holiday and Boxing Day hours only in a payslip
 * holding those days, as a save can restore figures into hidden rows. The ONE gate, for the gross, the Holiday Pay
 * Premium and back pay alike.
 * @param {import('./paycalc-periods.js').Period} p
 * @param {(hId: string, mId: string) => number} hours one row's hours, by its two field ids
 * @param {{ hasBankHoliday: (p: any) => boolean, hasBoxingDay: (p: any) => boolean }} days
 */
export function countedHours(p, hours, { hasBankHoliday, hasBoxingDay }) {
  const hasBh = hasBankHoliday(p);
  return {
    satHrs:  hours('satH', 'satM'),
    bhHrs:   hasBh ? hours('bhH', 'bhM') : 0,
    bhOtHrs: hasBh ? hours('bhOtH', 'bhOtM') : 0,
    otHrs:   hours('otH', 'otM'),
    rdwHrs:  hours('rdwH', 'rdwM'),
    sunHrs:  hours('sunH', 'sunM'),
    boxHrs:  hasBoxingDay(p) ? hours('boxH', 'boxM') : 0,
  };
}

/**
 * A payslip's gross from its hours. A JOINER'S share scales London and contracted hours.
 * @param {any} p @param {TaxYear} ty its TAX_YEARS row
 * @param {{ rate: number, peerDays: number, otherAdj: number, hours: (hId: string, mId: string) => number,
 *   hasBankHoliday: (p: any) => boolean, hasBoxingDay: (p: any) => boolean, getProRateFactor: (p: any) => number,
 *   getEffectiveContr: (p: any) => number }} i
 * @returns {ReturnType<typeof computeGross> & Record<'london'|'effContr'|'satHrs'|'bhHrs'|'bhOtHrs'|'oHrs'|'rHrs'|'sHrs'|'bHrs', number>}
 */
export function payslipGross(p, ty, { rate, peerDays, otherAdj, hours, hasBankHoliday, hasBoxingDay, getProRateFactor, getEffectiveContr }) {
  const london  = getLondonAllowanceForPeriod(p, ty) * getProRateFactor(p);
  const { satHrs, bhHrs, bhOtHrs, otHrs: oHrs, rdwHrs: rHrs, sunHrs: sHrs, boxHrs: bHrs } = countedHours(p, hours, { hasBankHoliday, hasBoxingDay });
  const effContr = getEffectiveContr(p);
  return { london, effContr, satHrs, bhHrs, bhOtHrs, oHrs, rHrs, sHrs, bHrs,
    ...computeGross({ effContr, rate, satHrs, bhHrs, bhOtHrs, oHrs, rHrs, sHrs, bHrs, peerDays, otherAdj, london }) };
}

/** One "week 1" or "month 1", in any of the ways a payslip prints it. */
const WEEK_OR_MONTH_1 = '(?:W(?:EEK|K)?|M(?:ONTH|TH)?)1';
/** The week 1 / month 1 marker at the end of a code, spaces removed: W1, M1, X, Wk1, Mth1, "Week 1/Month 1"; after a
 *  slash or a dash, or in brackets. */
const NON_CUMULATIVE_MARKER = new RegExp(`[/-]?\\(?(?:${WEEK_OR_MONTH_1}(?:[/-]?${WEEK_OR_MONTH_1})?|X)\\)?$`);

/**
 * A tax code as this calculator reads it: the ONE reader. A WEEK 1 / MONTH 1 code taxes each payslip on its own.
 *  - Spaces go BEFORE the default, so an all-space box is 1257L, not an unrecognised empty code.
 *  - A Welsh C prefix is dropped (Welsh rates are England's): CBR/CD0/CD1/CNT price as BR/D0/D1/NT, and C0T keeps no
 *    allowance.
 * @param {unknown} taxCode  the Tax Code box's text
 * @returns {{ code: string, base: string, marker: string, nonCumulative: boolean, scottish: boolean,
 *   recognised: boolean }}
 *   code — upper case, spaces removed, 1257L when blank: what the member is told was used;
 *   base — the code without its marker or a Welsh C; marker — the week 1 / month 1 text, or '';
 *   recognised — a shape this engine prices on its own terms. An unknown one is priced on the DEFAULT allowance, so
 *   `code` is then what was typed, not what was priced. FOUR DIGITS AT MOST: five is £100,000 of tax-free pay, so a digit
 *   typed twice ("12257L"), which took no tax at all and said nothing.
 */
export function readTaxCode(taxCode) {
  // A payslip with no Hours column prints "1257L / 0": the 0 says it is NOT a week 1 code.
  const code = String(taxCode ?? '').toUpperCase().replace(/\s+/g, '').replace(/\/0$/, '') || '1257L';
  const found = NON_CUMULATIVE_MARKER.exec(code);
  const marker = found ? found[0] : '';
  const base = code.slice(0, code.length - marker.length).replace(/^C/, '');
  return {
    code, base, marker, nonCumulative: !!found, scottish: /^S/.test(base),
    // Mirrors computeTax's branches.
    recognised: /^(NT|S?BR|S?D[01]|SD[23]|S?0T|S?K\d{1,4}|S?\d{1,4}[LMNT])$/.test(base),
  };
}

/**
 * A week's tax-free pay for the number in a code, or a K code's additional pay (HMRC, PAYE tax table routines, 4.3.1): £96.16 for each
 * whole 500 below it, and for the rest ((number × 10) + 9) ÷ 52, UP to the penny. A four-weekly payslip takes four. On twelve real
 * payslips the tax is right to the penny this way; the year's figure ÷ 13 took 40p too much on four of them (VAL-PAY-011).
 * @param {number} n @returns {number}
 */
export function freePayWeek(n) {
  if (n <= 0) return 0;
  const whole = Math.floor((n - 1) / 500);
  return (Math.ceil(((n - whole * 500) * 10 + 9) * 100 / 52) + whole * 9616) / 100;
}

/**
 * How far Year to Date Tax Paid may sit above or below a normal working of the code before the figures are judged not
 * to come from it (owner decision). Real payslips land to the penny on 1257L, so £2 is rounding room.
 */
export const YTD_FIT_TOLERANCE = 2;

/**
 * Income tax for a pay period: nL, BR, D0, D1, NT, 0T, Kn, week 1 / month 1, S prefix (Scottish). With both ytdPay and
 * ytdTax non-null, a cumulative code and figures that FIT it, HMRC cumulative PAYE (YTD owed − collected); else a
 * per-period estimate.
 * @param {number} sacGross - Post-pension-sacrifice gross
 * @param {string} taxCode  - Raw PAYE code, e.g. '1257L', 'S1257L', 'BR', 'K500', '1257LW1'
 * @param {{ tax: object, scottishTax: object }} t - getThresholds() result
 * @param {object} [opts]
 * @param {number|null} [opts.ytdPay]    - YTD pay from last payslip; null = not provided
 * @param {number|null} [opts.ytdTax]    - YTD tax from last payslip; null = not provided
 * @param {number|null} [opts.periodN]   - HMRC 4-weekly period number 1–13 (required for cumulative)
 * @param {number} [opts.otherDeductions] - NI and student loans this payslip takes: the cumulative
 *   tax is bounded by what they leave of the pay
 * @returns {{ tax: number, usingCumulative: boolean, refund: number, code: string, recognised: boolean,
 *   payLimited: boolean, ytdMisfit: { expected: number, paid: number } | null }}
 *   refund — tax the cumulative recalculation says was over-collected; never netted into `tax`.
 *   payLimited — the pay bound set the tax: the figures ask for more than this payslip can pay. A safety net only: a
 *   mistyped figure is `ytdMisfit`'s since both directions are checked. ytdMisfit — the Year to Date figures could not have come from this code, so they were NOT used:
 *   `expected` is what the code would have taken by their payslip, `paid` the Tax Paid given; null when they fit, or
 *   were not given. code, recognised — readTaxCode's: an unrecognised code must never be quoted as applied.
 */
export function computeTax(sacGross, taxCode, t, { ytdPay = null, ytdTax = null, periodN = null, otherDeductions = 0 } = {}) {
  const { code: rawCode, base: baseCode, nonCumulative: isNonCum, scottish: isScottish, recognised } = readTaxCode(taxCode);
  const TAX = /** @type {any} */ (t.tax), SCOT = /** @type {any} */ (t.scottishTax);

  function resolvePA(/** @type {boolean} */ cumulative) {
    let pa = (isScottish ? SCOT : TAX).pa;
    if (baseCode === '0T' || baseCode === 'S0T') return 0;
    // On the CUMULATIVE path, and for a week 1 / month 1 code, which 8.1 works as a year's first payslip, HMRC's own weekly free pay
    // (`freePayWeek`); NEVER on the one-payslip estimate of a cumulative code, which leaves the 9 out: MEASURED both ways against
    // the real payslips, and "consistent" fails them (paycalc.md).
    const byWeek = cumulative || isNonCum;
    const free = (/** @type {string} */ n) => (byWeek ? freePayWeek(parseInt(n, 10)) * 4 : parseInt(n, 10) * 10 / P_YR);
    const km = baseCode.match(/^S?K(\d{1,4})$/);
    if (km) return -free(km[1]); // K code: negative allowance
    // L, M, N and T all encode the allowance as code number × 10; the suffix only says WHY.
    const nm = baseCode.match(/^S?(\d{1,4})[LMNT]$/);
    if (nm) return free(nm[1]);
    return pa;
  }

  function taxOnAmount(/** @type {number} */ amount, /** @type {number|null} */ scale) {
    if (baseCode === 'NT') return 0;
    // The flat-rate codes: the whole of the pay, floored to the pound like every other code's (HMRC, PAYE tax table
    // routines, 5.4 and 6.4).
    const wholePay = floorPounds(amount);
    if (baseCode === 'BR' || baseCode === 'SBR') return wholePay * (isScottish ? SCOT.bands[1].rate : TAX.r20);
    // SD0 = Scottish INTERMEDIATE (bands[2]); SD1 = Scottish HIGHER (bands[3]). rUK D0 = higher, D1 = additional.
    if (baseCode === 'D0' || baseCode === 'SD0') return wholePay * (isScottish ? SCOT.bands[2].rate : TAX.r40);
    if (baseCode === 'D1' || baseCode === 'SD1') return wholePay * (isScottish ? SCOT.bands[3].rate : TAX.r45);
    // SD2 = Scottish ADVANCED (bands[4]); SD3 = Scottish TOP (bands[5]): there is no rUK D2 or D3.
    if (baseCode === 'SD2') return wholePay * SCOT.bands[4].rate;
    if (baseCode === 'SD3') return wholePay * SCOT.bands[5].rate;
    const pa = resolvePA(scale != null);
    const scaledPa = pa * (scale || 1);
    // HMRC floors taxable income to the whole pound before applying rates (verified against real payslips).
    const taxable = floorPounds(Math.max(0, amount - scaledPa));
    if (isScottish) return calcBandedTax(taxable, SCOT.bands, scale || 1);
    // HMRC's tables band TAXABLE pay at fixed thresholds whatever the code's allowance: 20% to £37,700, 40% to
    // £125,140, 45% above. So the higher band is 125,140 − 37,700 wide, NOT TAX.h − TAX.b, which starts 45% one
    // allowance early for 0T and K codes.
    const basicBand = Math.max(0, (TAX.b - TAX.pa)) * (scale || 1);
    const highBand  = Math.max(0, TAX.h - (TAX.b - TAX.pa)) * (scale || 1);
    if      (taxable <= basicBand)            return taxable * TAX.r20;
    else if (taxable <= basicBand + highBand) return basicBand * TAX.r20 + (taxable - basicBand) * TAX.r40;
    else                                      return basicBand * TAX.r20 + highBand * TAX.r40 + (taxable - basicBand - highBand) * TAX.r45;
  }

  // Cumulative PAYE: tax owed on all YTD income less what was collected. BOTH ytdPay and ytdTax must be non-null (0 is
  // valid; null = not provided): ytdTax defaulting to 0 would massively overstate tax.
  // HMRC's "overriding limit" (PAYE Regs, reg 23): tax DEDUCTED may never exceed 50% of the period's taxable payment. It
  // stands for every code, but only a K code's own working can reach it; figures that fit any other code cannot, and one that does not is bounded by the pay. Next period's cumulative working collects the rest, so this caps the deduction, not the liability.
  const isKCode = /^S?K\d{1,4}$/.test(baseCode);
  const overridingLimit = isKCode ? Math.max(0, sacGross) * 0.5 : Infinity;
  /** This payslip on its own: the estimate without Year to Date figures. */
  const standard = () => ({ tax: taxPennies(Math.min(taxOnAmount(sacGross, null), overridingLimit)), usingCumulative: false,
    payLimited: false, refund: 0, code: rawCode, recognised, ytdMisfit: null });

  if (ytdPay != null && ytdTax != null && !isNonCum && periodN !== null) {
    const N = periodN;
    // THE FIGURES MUST FIT THE CODE (owner decision): the Tax Paid on the payslip they came from (period N − 1) is what
    // this code takes on its Taxable Pay, to within pennies. Paid well beyond that (a week 1 basis, a code just
    // changed, a typo), cumulative would report the gap as a REFUND and take no tax, so the figures are not used.
    // UNDER THE CODE TOO (owner decision): most often a Settings code with LESS tax-free pay than the payslip's, or
    // figures filed a payslip early, either of which would charge the year's "shortfall" on this payslip. Accepted
    // cost: a code genuinely lowered gets this payslip's tax on its own, and the line says payroll may take more. K
    // codes are left out of this side: the 50% limit leaves their Tax Paid short. Period 1 has nothing to compare.
    if (N > 1) {
      const expected = taxPennies(taxOnAmount(ytdPay, N - 1));
      const gap = _clean(ytdTax - expected);   // £2.00 exactly is not more than £2
      if (gap > YTD_FIT_TOLERANCE || (gap < -YTD_FIT_TOLERANCE && !isKCode)) {
        return { ...standard(), ytdMisfit: { expected, paid: ytdTax } };
      }
    }
    const cumGross = ytdPay + sacGross;
    const cumTaxDue = taxPennies(taxOnAmount(cumGross, N));
    // An OVER-collected year keeps the deduction at £0, as netting a refund would let one mistyped figure invent money,
    // but is REPORTED. And NEVER MORE THAN THE PAY LEAVES after NI and loans, or a mistyped Tax Paid makes the
    // take-home negative; `payLimited` lets the result say the figures look wrong.
    const due = Math.min(Math.max(0, cumTaxDue - ytdTax), overridingLimit);
    const payLeft = Math.max(0, sacGross - otherDeductions);
    return { tax: taxPennies(Math.min(due, payLeft)), usingCumulative: true, payLimited: due > payLeft,
             refund: Math.max(0, ytdTax - cumTaxDue), code: rawCode, recognised, ytdMisfit: null };
  }

  return standard();
}

/**
 * National Insurance: 8% between PT and UEL; 2% above UEL.
 * @param {number} sacGross - Post-pension-sacrifice gross
 * @param {{ pt: number, uel: number, r8: number, r2: number }} ni
 * @returns {number}
 */
export function computeNI(sacGross, ni) {
  if (sacGross <= ni.pt) return 0;
  // Each band to the penny on its own, then added, as HMRC's worked examples do.
  const main  = niPennies((Math.min(sacGross, ni.uel) - ni.pt) * ni.r8);
  const upper = niPennies(Math.max(0, sacGross - ni.uel) * ni.r2);
  return Math.round((main + upper) * 100) / 100;
}

/**
 * Student Loan repayment, rounded down to the whole pound (HMRC).
 * @param {number} sacGross   - Post-pension-sacrifice gross
 * @param {string} plan       - 'plan1'|'plan2'|'plan4'|'plan5'|'postgrad'|'none'
 * @param {object} slByYear   - SL_BY_YEAR[yearLabel] (per-year plan threshold map)
 * @param {boolean} [skip]    - True when staff mark "not deducted this period"
 * @returns {number}
 */
export function computeSL(sacGross, plan, slByYear, skip = false) {
  if (skip || plan === 'none' || !slByYear) return 0;
  const slPlan = (/** @type {Record<string, any>} */ (slByYear))[plan];
  if (!slPlan) return 0;   // not repayable this year (e.g. Plan 5 in 2025/26)
  // HMRC method ("Collection of student loans", 3): earnings less the period threshold (annual ÷ 13, floored to the
  // PENNY; National Insurance's limits are worked another way, `niLimit`), the rate on the FULL excess
  // (pence included), then the DEDUCTION rounded DOWN to a whole pound.
  // ⚠️ Do NOT add a whole-pound floor on the excess: a real Plan 1 payslip then comes out £1 short.
  return floorPounds(Math.max(0, sacGross - loanThreshold(slPlan.t)) * slPlan.r);
}

/** A loan's threshold for one payslip, floored to the PENNY: what is deducted from, and what the breakdown names.
 *  @param {number} t the plan's annual figure ÷ 13 */
export const loanThreshold = t => Math.floor(t * 100) / 100;

/**
 * Price ONE payslip from its gross: pension off the top (salary sacrifice), NI and student loans on what is left, then
 * income tax, then the take-home as the rows show it. The ONE pricing pipeline: `calculate()` and `computeYearSoFar`
 * both call it, so the year so far cannot disagree with its payslips.
 *
 * TAXABLE PAY IS WHOLE PENNIES BEFORE ANYTHING IS WORKED ON IT: a payslip prints and pays it so, and a fraction of a
 * penny left in crosses the pound under HMRC's rounding down (up to 45p of tax, or £1 of a loan). Every figure here is
 * a row as shown, so the rows always add up to the take-home.
 *
 * It decides NOTHING about its inputs; the caller does (for the payslip on screen, `takeHomeInputs`). NI and loans come
 * BEFORE tax because the cumulative tax is bounded by what they leave (`otherDeductions`).
 * @param {object} i
 * @param {number} i.gross        - the payslip's gross BEFORE the pension, any opt-in lumps included
 * @param {number} i.pension      - the pension deducted, already resolved and floored by the caller
 * @param {string} i.taxCode      - the Tax Code box's text (computeTax reads it through readTaxCode)
 * @param {{ tax: any, scottishTax: any, ni: any, sl: any }} i.thresholds - getThresholds() for its year
 * @param {string} i.plan         - the undergraduate plan, 'none' for none
 * @param {boolean} i.pgLoan      - a Postgraduate Loan as well
 * @param {boolean} [i.slSkip]    - this payslip's "not deducted this period" tick
 * @param {boolean} [i.slPaidOff] - deductions have stopped from an earlier payslip (both loans)
 * @param {{ ytdPay?: number|null, ytdTax?: number|null, periodN?: number|null }} [i.taxOptions] -
 *   handed to computeTax as they are
 * @returns {ReturnType<typeof computeTax> & { sacGross: number, ni: number, slUnder: number,
 *   slPost: number, sl: number, net: number, taxStandalone: number }}
 *   sacGross — Taxable Pay: total pay less the pension, each to the penny as its row shows it.
 *   taxStandalone — the Income Tax THIS PAYSLIP ALONE would take, with no Year to Date figures. It moves no figure, and
 *   it IS `tax` whenever the cumulative method did not run.
 */
export function pricePayslip({ gross, pension, taxCode, thresholds, plan, pgLoan, slSkip = false, slPaidOff = false, taxOptions = {} }) {
  const sacGross = Math.max(0, shownPennies(shownPennies(gross) - shownPennies(pension)));
  const ni       = computeNI(sacGross, thresholds.ni);
  const slUnder  = slPaidOff ? 0 : computeSL(sacGross, plan, thresholds.sl, slSkip);
  const slPost   = (pgLoan && !slPaidOff) ? computeSL(sacGross, 'postgrad', thresholds.sl, slSkip) : 0;
  const sl       = slUnder + slPost;
  const taxed    = computeTax(sacGross, taxCode, thresholds, { ...taxOptions, otherDeductions: ni + sl });
  const taxStandalone = taxed.usingCumulative
    ? computeTax(sacGross, taxCode, thresholds, { periodN: taxOptions.periodN ?? null, otherDeductions: ni + sl }).tax
    : taxed.tax;
  const net = shownPennies(sacGross - taxed.tax - ni - sl);
  return { ...taxed, sacGross, ni, slUnder, slPost, sl, net, taxStandalone };
}

/**
 * WHAT THE PAYSLIP ON SCREEN IS PRICED ON — kept out of `calculate()` so a test can CALL each rule. Every one breaks
 * quietly: the £ stays plausible.
 *
 * 1. BACK PAY joins only on the payslip it is paid in, and only once ticked in (opt-in, OFF by default).
 * 2. THE HOLIDAY PAY PREMIUM joins only once ticked. `premium.amount` is already THIS payslip's figure. A banner may
 *    say "Includes" only about the two sums returned here (`bpThisPeriod`, `hppForPeriod`), never sums merely
 *    available.
 * 3. A BLANK OR UNREADABLE PENSION BOX ("." mid-edit, or one typed with a minus) is THIS payslip's default, never £0; a
 *    typed 0 is a genuine opt-out. Floored at 0 here too: a negative would inflate the take-home.
 * 4. THE STUDENT-LOAN STOP: deductions end from ONE payslip onward while earlier ones keep theirs (setting the plan to
 *    None would strip those too); both loans stop together. The select's choice WHEN IT HOLDS ONE, else what is STORED:
 *    a stop naming a payslip the list no longer offers selects nothing there and must stay in force. But a CHOSEN "No —
 *    still deducted" ('') is an answer and wins over the record, or a stored stop overrules the "No" on screen whenever
 *    saving it was refused. saveSettings follows the same rule.
 * 5. YEAR TO DATE FIGURES are used only on the payslip STRAIGHT AFTER the one they came from: anywhere else they would
 *    be read as last payslip's totals and skew the tax. A blank or unreadable box is NULL, never 0: computeTax needs
 *    BOTH, and 0 is a figure.
 * 6. `periodN` is the payslip's place in its tax year (`periodInTaxYear`).
 * @param {object} i
 * @param {{ num: number }} i.p  the payslip on screen
 * @param {{ first: number }} i.ty  its tax year
 * @param {number} i.gross  computeGross's gross: the hours, the allowances and the adjustment
 * @param {{ pNum: number, amount: number, included: boolean }} i.backPay  the back-pay card's lump
 *   (bpState): the payslip it is paid in (0 for none), the sum, and the member's tick
 * @param {{ amount: number, included: boolean }} i.premium  the Holiday Pay Premium landing on this
 *   payslip (0 where none does) and the tick for its tax year
 * @param {number|null} i.pensionBox  the pension box, read (null: blank or unreadable)
 * @param {number} i.pensionDefault  this payslip's default pension (periodDefaultPension)
 * @param {string|null} [i.slStopShown]  the stop select's CHOICE ('' for "No — still deducted"), or
 *   null/undefined when it holds none (nothing selected, or no select on the page)
 * @param {string|null} [i.slStopStored]  the stop as stored (SK.slPaidOff)
 * @param {number|null} i.ytdPay  the Taxable Pay box, read (null: blank or unreadable)
 * @param {number|null} i.ytdTax  the Tax Paid box, read (null: blank or unreadable)
 * @param {number} i.ytdSrc  the payslip the figures came from (0: none recorded)
 * @param {string} i.plan  the undergraduate plan, 'none' for none
 * @param {boolean} i.pgLoan  a Postgraduate Loan as well
 * @param {boolean} i.slSkip  this payslip's "not deducted this period" tick
 * @param {string} i.taxCode  the Tax Code box's text
 * @param {{ tax: any, scottishTax: any, ni: any, sl: any }} i.thresholds  getThresholds() for its year
 * @returns {{ bpThisPeriod: number, hppForPeriod: number, grossWithBp: number, pension: number,
 *   slStopFrom: number, slPaidOff: boolean, pricing: Parameters<typeof pricePayslip>[0] }}
 *   `pricing` is pricePayslip's whole argument; `slStopFrom` the stop's payslip (0: still deducted)
 */
export function takeHomeInputs({ p, ty, gross, backPay, premium, pensionBox, pensionDefault,
                                 slStopShown, slStopStored, ytdPay, ytdTax, ytdSrc,
                                 plan, pgLoan, slSkip, taxCode, thresholds }) {
  const bpThisPeriod = (backPay.pNum > 0 && backPay.pNum === p.num && backPay.included) ? backPay.amount : 0;
  const hppForPeriod = premium.included ? premium.amount : 0;
  const grossWithBp  = gross + bpThisPeriod + hppForPeriod;
  const pension      = pensionBox != null ? Math.max(0, pensionBox) : pensionDefault;
  const slStopFrom   = parseInt((slStopShown ?? slStopStored) || '', 10) || 0;
  const slPaidOff    = !!(slStopFrom && p.num >= slStopFrom);
  const anchored     = !!ytdSrc && p.num === ytdSrc + 1;
  const taxOptions   = { ytdPay: anchored ? ytdPay : null, ytdTax: anchored ? ytdTax : null, periodN: periodInTaxYear(p, ty) };
  return {
    bpThisPeriod, hppForPeriod, grossWithBp, pension, slStopFrom, slPaidOff,
    pricing: { gross: grossWithBp, pension, plan, pgLoan, slSkip, slPaidOff, thresholds, taxCode, taxOptions },
  };
}
