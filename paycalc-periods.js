// @ts-check
/**
 * paycalc-periods.js — Period arithmetic and select UI for paycalc.html.
 *
 * Owns: CONFIG (period anchor + tax years), the periods, bank holiday detection, the payslip selects, tax-year
 *   tabs, period navigation, and which payslip a Year to Date pair came from.
 * Does NOT own: grade/settings persistence (paycalc-settings.js), the calculation (paycalc-price-and-paint.js,
 *   over the pay maths in paycalc-calc.js), roster hints (paycalc-roster-hint.js).
 */

import {
  P_YR, TAX_YEARS, getTaxYearForOffset, readTaxCode, periodInTaxYear, offsetOf, pNumAt, firstPNumOf, lastPNumOf,
} from './paycalc-calc.js';
import { getBankHolidays } from './roster-data.js';
import { periodsInTaxYear } from './paycalc-hpp-schedule.js';
import { fdLong, fdShort } from './paycalc-format.js';
import { MONTH_NAMES } from './date-format.js';

// ── CONFIG ──
// ⚠️ TAX YEAR ROLLOVER: add the new year to TAX_YEARS and the threshold tables in paycalc-calc.js. NOTHING
// here moves by hand (docs/PAYCALC_REFERENCE.md → "The tax year rollover"):
//   · LAST_OFFSET is READ from TAX_YEARS.
//   · ANCHOR_DATE never moves: saved payslips are keyed `pNumAt(offset)`, so a new anchor re-dates every entry.
//   · FIRST_OFFSET is a literal, NOT TAX_YEARS[0]: opt-out, loan stop and Year to Date source are stored as
//   payslip numbers, so retiring a year needs its own decision and a migration.
// NB: `num` is an INTERNAL monotonic id (37…75), NOT the payslip's printed period. Use payslipPeriodNum() for
// labels; never key storage or maths off the printed number.
export const CONFIG = {
  ANCHOR_DATE:    new Date(2026, 1, 13, 12, 0, 0), // internal num 48 payday: 13 Feb 2026 (printed "Period 48"), noon local — MUST be noon to preserve the calcProRateFactor half-day invariant
  PERIOD_DAYS:    28,
  PERIODS_PER_YR: P_YR,
  FIRST_OFFSET:   -11,   // internal num 37 — first period of 2025/26 (~11 Apr 2025; printed "Period 4")
  LAST_OFFSET:    TAX_YEARS[TAX_YEARS.length - 1].last,   // today 27: internal num 75, the last of 2027/28 (payday 10 Mar 2028; printed "Period 52")
  TAX_YEARS,             // imported from paycalc-calc.js
};

// ── PAY PERIODS ──
//   cutoff  = Saturday (last day shifts count; also the hours-submission deadline)
//   start   = Sunday after the previous period's cutoff (first day shifts count)
//   payday  = Friday 6 days after cutoff
// Fully determined by CONFIG, so cached once (calculate() runs several times per keystroke).
/** One pay period, as `getPeriods` builds it. `num` is the INTERNAL id (above), never the printed one.
 *  @typedef {{ payday: Date, start: Date, cutoff: Date, num: number }} Period */
/** @type {Period[]|null} */
let _periodsCache = null;

/** Every pay period in the supported range, oldest first. */
export function getPeriods() {
  if (_periodsCache) return _periodsCache;
  /** @type {Period[]} */
  const out = [];
  for (let offset = CONFIG.FIRST_OFFSET; offset <= CONFIG.LAST_OFFSET; offset++) {
    const payday = new Date(CONFIG.ANCHOR_DATE);
    payday.setDate(payday.getDate() + offset * CONFIG.PERIOD_DAYS);
    const cutoff = new Date(payday); cutoff.setDate(cutoff.getDate() - 6);
    // cutoff − 27 days (not payday − 27)
    const start  = new Date(cutoff); start.setDate(start.getDate() - CONFIG.PERIOD_DAYS + 1);
    out.push({ payday, start, cutoff, num: pNumAt(offset) });
  }
  _periodsCache = out;
  return out;
}

/**
 * @param {number} n  an internal `p.num` (37…75), never the number printed on the payslip
 * @returns {Period|undefined}
 */
export function periodByNum(n) {
  return getPeriods().find((/** @type {Period} */ x) => x.num === n);
}

/**
 * The period number as PRINTED ON THE PAYSLIP: the cumulative WEEK within the tax year, 4 per period, reset
 * every April — "Period 4" … "Period 52" (confirmed by the owner).
 *
 * DISPLAY-ONLY: it repeats every year, so never store it or key off it; `p.num` is the key.
 * @param {{ num: number }} p
 * @returns {number} 4, 8, … 48, 52
 */
export function payslipPeriodNum(p) {
  const ty = getTaxYearForOffset(offsetOf(p.num));
  return 4 * periodInTaxYear(p, ty);   // the 1-based period within the tax year; ×4 = weeks
}

// ── MEMBER VISIBILITY CLAMP ── A new starter sees no tax years before the one they joined in; a year is fully
// visible or fully hidden. The coordinator sets it with setEarliestVisiblePeriod(getLoggedMember()) — passed in,
// as importing it would be circular.

/** Earliest period num the current member may view; null = not set yet (no clamp). @type {number|null} */
let _earliestVisiblePNum = null;
/** The first payslip the current member was employed for; null = not set yet (the grid's first). @type {number|null} */
let _firstEmployedPNum = null;

/**
 * The first payslip a member was employed for: the first period ending on or after their start date, exactly
 * where `calcProRateFactor` stops being 0. No `startDate`, or a full-year `noProRate` secondment return, counts
 * from the grid's first payslip.
 * @param {import('./roster-data.js').TeamMember|null|undefined} member @returns {Period} the period
 */
function _joinPeriod(member) {
  const periods = getPeriods();
  const start = member?.startDate;
  if (!start || member?.noProRate) return periods[0];
  return periods.find((/** @type {Period} */ p) => start <= p.cutoff) || periods[periods.length - 1];
}

/**
 * The earliest period a member may view: the first of their JOIN tax year (`_joinPeriod`). Pure.
 * @param {import('./roster-data.js').TeamMember|null|undefined} member
 * @returns {number} period num (>= the supported range's first period).
 */
export function computeEarliestVisiblePNum(member) {
  const floor = pNumAt(CONFIG.FIRST_OFFSET);
  const joinTy = getTaxYearForOffset(offsetOf(_joinPeriod(member).num));
  return Math.max(floor, firstPNumOf(joinTy));
}

/**
 * The payslips the Pay page can show `member`: the span both the page's gate and Settings' Pay Calculator Data card
 * ask `payCalculatorPrices` (pay-audience.js) over, so both admit the same members. Pure.
 * @param {import('./roster-data.js').TeamMember|null|undefined} member
 * @returns {Period[]}
 */
export function payslipsShownTo(member) {
  const floor = computeEarliestVisiblePNum(member);
  return getPeriods().filter((/** @type {Period} */ p) => p.num >= floor);
}

/** Record the current member's earliest visible period and first employed payslip (the Year to Date rules keep to
 *  the second: an earlier payslip has no figures of theirs). Call once from init, before building selects. */
export function setEarliestVisiblePeriod(/** @type {import('./roster-data.js').TeamMember|null|undefined} */ member) {
  _earliestVisiblePNum = computeEarliestVisiblePNum(member);
  _firstEmployedPNum = _joinPeriod(member).num;
}

/** The first payslip the current member was employed for (the grid's first if unset). */
function _firstEmployed() {
  return _firstEmployedPNum ?? pNumAt(CONFIG.FIRST_OFFSET);
}

/** The stored earliest visible period num (the supported range's first period if unset). */
export function getEarliestVisiblePNum() {
  return _earliestVisiblePNum ?? pNumAt(CONFIG.FIRST_OFFSET);
}

/** getPeriods() filtered to the periods the current member may view. */
export function visiblePeriods() {
  const floor = getEarliestVisiblePNum();
  return getPeriods().filter((/** @type {Period} */ p) => p.num >= floor);
}

/** Is any period of the tax year visible to the current member? */
export function isTaxYearVisible(/** @type {{ last: number }} */ ty) {
  return lastPNumOf(ty) >= getEarliestVisiblePNum();
}

/**
 * TODAY's period number: the first whose payday is still to come. Independent of the SELECTED period — the
 * back-pay accrual caps arrears at it, so viewing a future period cannot accrue weeks not yet worked.
 */
export function todaysPeriodNum() {
  return _todayAt(new Date()).today;
}

/** The tax year holding today's payslip — not the newest on the table, which is offered before it starts.
 *  @returns {typeof TAX_YEARS[number]} */
export function currentTaxYear() { return getTaxYearForOffset(offsetOf(todaysPeriodNum())); }

/** Is today's payslip in this tax year, or past it? @param {{ first: number }} ty */
export function taxYearBegun(ty) { return firstPNumOf(ty) <= todaysPeriodNum(); }

/** The number of the period on screen. */
export function currentPeriodNum() {
  return +(/** @type {HTMLSelectElement} */ (document.getElementById('periodSelect'))).value;
}

/** The period on screen — undefined before the selector is built. @returns {Period|undefined} */
export function viewedPeriod() {
  return periodByNum(currentPeriodNum());
}

/** True if 26 Dec falls within this period's shift window. */
export function hasBoxingDay(/** @type {{ start: Date, cutoff: Date }} */ p) {
  const start  = new Date(p.start.getFullYear(),  p.start.getMonth(),  p.start.getDate());
  const cutoff = new Date(p.cutoff.getFullYear(), p.cutoff.getMonth(), p.cutoff.getDate());
  for (let y = start.getFullYear(); y <= cutoff.getFullYear(); y++) {
    const bd = new Date(y, 11, 26);
    if (bd >= start && bd <= cutoff) return true;
  }
  return false;
}

// ── BANK HOLIDAY DETECTION ──
/** @type {WeakMap<Date[], Date[]>} */
const _bhsByList = new WeakMap();
/**
 * The year's bank holidays priced as bank holidays: every one but Boxing Day (26 Dec), priced on its own at 3×
 * (hasBoxingDay). The one definition, shared with paycalc-roster-suggestions.js; cached, as it is hot in recalc.
 * @param {number} year @returns {Date[]}
 */
export function bhsForYear(year) {
  const all = /** @type {Date[]} */ (getBankHolidays(year));   // kept per year by roster-data.js
  let bhs = _bhsByList.get(all);
  if (!bhs) {
    bhs = all.filter((/** @type {Date} */ d) => !(d.getMonth() === 11 && d.getDate() === 26));
    _bhsByList.set(all, bhs);
  }
  return bhs;
}

/** True if any bank holiday (excluding Boxing Day) falls within this period. */
export function hasBankHoliday(/** @type {{ start: Date, cutoff: Date }} */ p) {
  const start  = new Date(p.start.getFullYear(),  p.start.getMonth(),  p.start.getDate());
  const cutoff = new Date(p.cutoff.getFullYear(), p.cutoff.getMonth(), p.cutoff.getDate());
  const years  = new Set([start.getFullYear(), cutoff.getFullYear()]);
  for (const y of years) {
    if (bhsForYear(y).some((/** @type {Date} */ bh) => bh >= start && bh <= cutoff)) return true;
  }
  return false;
}

// Rows shown or hidden by the period's content.
const CONDITIONAL_ROWS = [
  {
    condition: hasBankHoliday,
    rows:   ['bhRow', 'bhOtRow'],
    fields: ['bhH', 'bhM', 'bhOtH', 'bhOtM'],
  },
];

/** Show/hide the bank-holiday rows, blanking them when hidden. */
export function updateBhRows(/** @type {{ start: Date, cutoff: Date }} */ p) {
  CONDITIONAL_ROWS.forEach(({ condition, rows, fields }) => {
    const show = condition(p);
    rows.forEach(id => document.getElementById(id)?.classList.toggle('hidden', !show));
    if (!show) fields.forEach(id => { const el = document.getElementById(id); if (el) /** @type {HTMLInputElement} */ (el).value = ''; });
  });
}

// ── PERIOD SELECT ──
// Selects the payslip `pNum` — and does NOTHING when this select does not offer it, where `select.value = x`
// would empty the select (the back-pay paid-in list relies on that).
export function _setSelectPeriod(/** @type {HTMLElement|null} */ sel, /** @type {number} */ pNum) {
  for (const o of /** @type {HTMLSelectElement} */ (sel).options) {
    if (+o.value === pNum) {
      o.selected = true;
      // SAY SO: setting `selected` fires no event, and the enhanced trigger a member READS repaints on one, so
      // without this it goes on naming the period just left. Deliberately NOT bubbling: this fires on the initial
      // load too, and paycalc delegates `input` on #hoursCard to mark the hours touched.
      /** @type {HTMLSelectElement} */ (sel).dispatchEvent(new Event('input', { bubbles: false }));
      return;
    }
  }
}

/**
 * Append one option per payslip to `sel`, grouped by tax year, date first: "Paid 31 July 2026 · P20".
 * EVERY payslip list on the page is built here, so a member meets one way of naming a payslip: staff remember
 * paydates, not period numbers (owner decision), and the printed P-number is the cross-check. Every group is
 * headed "Tax year 2026/27" (owner decision).
 * @param {Node} sel  a select, or a fragment headed for one @param {Period[]} periods
 * @param {{ currentPNum?: number }} [o]  `currentPNum` marks the payslip being earned with "● "
 */
export function appendPayslipOptions(sel, periods, { currentPNum } = {}) {
  /** @type {HTMLOptGroupElement|null} */ let group = null;
  /** @type {string|null} */ let label = null;
  for (const p of periods) {
    const ty = getTaxYearForOffset(offsetOf(p.num));
    if (ty.label !== label) {
      label = ty.label;
      group = document.createElement('optgroup');
      group.label = `Tax year ${label}`;
      sel.appendChild(group);
    }
    const o = document.createElement('option');
    o.value = String(p.num);
    o.textContent = (currentPNum && p.num === currentPNum ? '● ' : '') + `Paid ${fdLong(p.payday)} · P${payslipPeriodNum(p)}`;
    /** @type {HTMLOptGroupElement} */ (group).appendChild(o);   // the first period always opens a group
  }
}

/**
 * Make a "from which payslip?" select able to SHOW the payslip already on record, even one the member can no longer
 * see. A select set to a value no option carries shows blank, which reads as "still deducted" — and the next save
 * erases the loan stop or MOVES the opt-out start. One the grid no longer generates is "An earlier payslip".
 * @param {HTMLSelectElement} sel
 * @param {number|null} num  the recorded payslip (internal `p.num`); nothing is added for none
 */
export function offerRecordedPayslip(sel, num) {
  if (!num || Array.from(sel.options).some(o => Number(o.value) === num)) return;
  const p = periodByNum(num);
  /** @type {Node} */ let node;
  if (p) {
    node = document.createDocumentFragment();
    appendPayslipOptions(node, [p]);
  } else {
    const o = document.createElement('option');
    o.value = String(num);
    o.textContent = 'An earlier payslip, before this list starts';
    node = o;
  }
  sel.insertBefore(node, sel.querySelector('optgroup'));
}

function _populatePeriodSelect(/** @type {HTMLElement|null} */ el, /** @type {Period[]} */ periods, { placeholder, currentPNum } = /** @type {{ placeholder?: string, currentPNum?: number }} */ ({})) {
  if (!el) return;
  el.innerHTML = placeholder ? `<option value="">${placeholder}</option>` : '';
  appendPayslipOptions(el, periods, { currentPNum });
}

/**
 * The line shown when a deep link names a payslip this calculator does not carry, so the current payslip is never
 * read as the one asked for. Pure; '' when there is nothing to say.
 * @param {string} askedFor  the date or month the link named, as words — '' when it matched
 * @param {Period[]} periods  the payslips on offer
 * @returns {string}
 */
export function periodLinkMissNote(askedFor, periods) {
  if (!askedFor || !periods.length) return '';
  return `There’s no payslip for ${askedFor} in the calculator — it covers payslips paid `
    + `${fdLong(periods[0].payday)} to ${fdLong(periods[periods.length - 1].payday)}.`;
}

/**
 * The payslip a MONTH means: the one PAID in it (owner decision), not the one whose shifts cover it. With two
 * paydays in a month, the first still to be paid, or the later once both are. Null when none is on offer.
 * THE MONTH WE ARE IN, ONCE ITS PAYDAY HAS GONE, MEANS THE NEXT PAYSLIP (owner decision), as the page's own
 * default does.
 * @param {Period[]} periods  the payslips on offer, oldest first
 * @param {number} year
 * @param {number} month  1-based, as the link writes it
 * @param {Date} [now]
 * @returns {Period|null}
 */
export function periodPaidInMonth(periods, year, month, now = new Date()) {
  const inMonth = periods.filter((/** @type {Period} */ p) => p.payday.getFullYear() === year && p.payday.getMonth() === month - 1);
  if (!inMonth.length) return null;
  const unpaid = inMonth.find((/** @type {Period} */ p) => p.payday > now);
  if (unpaid) return unpaid;
  const thisMonth = now.getFullYear() === year && now.getMonth() === month - 1;
  return (thisMonth && periods.find((/** @type {Period} */ p) => p.payday > now)) || inMonth[inMonth.length - 1];
}

/**
 * Fill the period selector and select the payslip a link asked for, else today's.
 *
 * @returns {number} today's visible payslip as the page opened (the ● anchor); the page reads
 *   `todaysVisiblePeriodNum` live after this.
 */
export function buildPeriodSelect() {
  const sel     = document.getElementById('periodSelect');
  const periods = visiblePeriods();
  const today   = new Date();

  // Asked of the VISIBLE periods, not `todaysPeriodNum`: for a starter added ahead of their start, today's period
  // is not in the list, and the first of theirs is the default.
  const _currentPNum = todaysVisiblePeriodNum(today);
  let defPNum        = _currentPNum;

  // The roster calendar's links pre-select a period.
  const _urlParams = new URLSearchParams(window.location.search);
  const _paydayParam = _urlParams.get('payday');
  const _monthParam  = _urlParams.get('month');
  let _askedFor = '';   // the payslip a link asked for and the list does not hold, as words
  if (_paydayParam) {
    const [_py, _pm, _pd] = _paydayParam.split('-').map(Number);
    const _matched = periods.find((/** @type {Period} */ p) =>
      p.payday.getFullYear() === _py &&
      p.payday.getMonth()    === _pm - 1 &&
      p.payday.getDate()     === _pd
    );
    if (_matched) defPNum = _matched.num;
    else if (_py && _pm >= 1 && _pm <= 12 && _pd) _askedFor = fdLong(new Date(_py, _pm - 1, _pd));
  } else if (_monthParam) {
    const [_my, _mm] = _monthParam.split('-').map(Number);
    const _matched = periodPaidInMonth(periods, _my, _mm, today);
    if (_matched) defPNum = _matched.num;
    // "June 2027" in full, as the paydays in the same sentence are (owner decision).
    else if (_my && _mm >= 1 && _mm <= 12) _askedFor = `${MONTH_NAMES[_mm - 1]} ${_my}`;
  }
  const _note = document.getElementById('periodLinkNote');
  if (_note) { _note.textContent = periodLinkMissNote(_askedFor, periods); _note.hidden = !_note.textContent; }

  _populatePeriodSelect(sel, periods, { currentPNum: _currentPNum });

  _setSelectPeriod(sel, defPNum);
  buildBackPayPeriodSelect();
  return _currentPNum;
}

// ── WHICH PAYSLIP A YEAR TO DATE PAIR CAME FROM ──
//
// Payslips are ISSUED before payday, so from a period's cut-off the member may already hold the payslip "today's"
// period will pay, and copy its Year to Date totals. Offering only paid payslips would anchor those figures one
// payslip early, and the cumulative method would count that payslip's pay twice.

/** @returns {{ upcoming: Period|null, today: number }} the first unpaid payslip and its number, at `now`. */
function _todayAt(/** @type {Date} */ now) {
  const periods = getPeriods();
  const upcoming = periods.find((/** @type {Period} */ p) => p.payday > now) ?? null;
  return { upcoming, today: upcoming ? upcoming.num : periods[periods.length - 1].num };
}

/**
 * Could the member be holding `p`'s payslip yet? From its CUT-OFF, not its payday. The ONE rule for the Year to Date
 * picker and "Check Your Payslip".
 * @param {{ cutoff: Date }} p @param {Date} [now]
 */
export function payslipMayBeInHand(p, now = new Date()) {
  return p.cutoff <= now;
}

/** Can the member check `p`? In hand, and theirs: never one from before they started, which their joining tax year still shows.
 *  @param {Period} p @param {Date} [now] */
export function payslipCanBeChecked(p, now = new Date()) { return p.num >= _firstEmployed() && payslipMayBeInHand(p, now); }

/** How long after its payday a payslip is still the one to check. */
const CHECK_FOR_MS = 7 * 86_400_000;
/**
 * The payslip to check NOW, or null: the latest that may be in hand, until a week after its payday. The page moves on to
 * the next payslip at midday on payday, the very day this one is wanted, so the check is offered from there too.
 * @param {Date} [now] @returns {Period|null}
 */
export function payslipToCheck(now = new Date()) {
  const p = getPeriods().filter((/** @type {Period} */ x) => payslipCanBeChecked(x, now)).pop();
  return p && now.getTime() - p.payday.getTime() < CHECK_FOR_MS ? p : null;
}

/**
 * May `p` be picked as the source of `ty`'s Year to Date figures? Any of the year's payslips that may be in hand,
 * never one from before the member started: it carries no figures of theirs.
 * @param {{ num: number, cutoff: Date }} p @param {{ first:number, last:number }} ty @param {Date} [now]
 * @param {number} [firstPNum] the member's first payslip
 */
export function ytdSourceOffered(p, ty, now = new Date(), firstPNum = _firstEmployed()) {
  if (p.num < firstPNumOf(ty) || p.num > lastPNumOf(ty) || p.num < firstPNum) return false;
  return payslipMayBeInHand(p, now);
}

/**
 * The payslip to anchor Year to Date figures to when the member has not said: the one before today's, clamped into the
 * year; the picker corrects it. Do not replace it with a stamp that records NOTHING until the member picks: one who
 * never picks is then stamped one payslip LATE (PAYCALC_REFERENCE.md → "Year to Date, the year so far and the payslip
 * check").
 * @param {{ first:number, last:number }} ty @param {Date} [now]
 * @returns {number} a period number
 */
export function ytdAutoSource(ty, now = new Date()) {
  const { today } = _todayAt(now);
  return Math.min(Math.max(today - 1, firstPNumOf(ty)), lastPNumOf(ty));
}

/**
 * The source to RECORD for `ty`'s Year to Date figures as the card loads, or null to record nothing. Only when no
 * source was EVER recorded (`raw` null) and there are figures. A recorded '0' is the member deliberately un-anchoring
 * them and is never re-stamped, or the cumulative method would quietly re-engage on figures they had detached. When
 * the automatic payslip cannot be in the member's hand, `YTD_SRC_EARLY` says so.
 * @param {string|null} raw  what storage holds @param {boolean} hasFigures
 * @param {{ first:number, last:number }} ty @param {Date} [now]
 * @param {number} [firstPNum] the member's first payslip
 * @returns {number|string|null} a period number, `YTD_SRC_EARLY`, or null
 */
export function ytdSourceToStamp(raw, hasFigures, ty, now = new Date(), firstPNum = _firstEmployed()) {
  if (raw != null || !hasFigures) return null;
  const src = ytdAutoSource(ty, now);
  // NEVER A PAYSLIP THAT CANNOT BE IN HAND: before the year's first payday, last year's totals would be read as
  // April's, a tax error of thousands. …AND NEVER RECORD NOTHING: the first load after that payslip's cut-off would
  // file them against it. So the marker.
  const srcP = periodByNum(src);
  return srcP && ytdSourceOffered(srcP, ty, now, firstPNum) ? src : YTD_SRC_EARLY;
}

/**
 * The source recorded for Year to Date figures entered while no payslip of the member's in that tax year could be in
 * hand — last year's totals typed in March, or a joiner's from before their first payslip. Every reader that parses a
 * source reads it as none, so the figures are used on no payslip and the card asks. Not '0' (the member's own "not
 * from a payslip"): figures TYPED in again are a first entry again (`refreshYtdSrc`), and the load never files them.
 */
export const YTD_SRC_EARLY = 'early';

/**
 * The source to MOVE `ty`'s Year to Date figures to as they are typed again, or null: new totals over an older source
 * double-count a payslip's pay. A source OLDER than the payslip `ytdCopyFrom` names moves to that one (the note names
 * it, the picker corrects it). Unrecorded → the stamp's business; a deliberate '0' stays detached; a newer source is
 * left alone.
 *
 * A YEAR THAT HAS ENDED: `ytdCopyFrom` names nothing once a payslip is paid, yet members copy the year's LAST payslip
 * for the premium estimate, and against an older source every later payslip's basic pay would count as premium pay. So
 * once that last payslip is in hand, figures typed again are taken to be its figures.
 * @param {string|null} raw  what storage holds
 * @param {{ p: Period|undefined, ty: { first: number, last?: number }, now?: Date, firstPNum?: number }} a
 * @returns {number|null}
 */
export function ytdSourceAfterRetype(raw, { p, ty, now = new Date(), firstPNum = _firstEmployed() }) {
  const src = parseInt(raw ?? '', 10) || 0;
  if (!src) return null;
  const from = ytdCopyFrom({ p, ty, now, firstPNum });
  if (from) return src < from.num ? from.num : null;
  const last = ty.last !== undefined ? periodByNum(pNumAt(ty.last)) : null;
  return last && src < last.num && last.num >= firstPNum && payslipMayBeInHand(last, now) ? last.num : null;
}

/**
 * What the Year to Date card says on payslip `p`: its TWO JOBS, each with its own status, and the header chip.
 *
 * FOR YOUR TAX. "IN USE" IS WHAT computeTax DID (`inUse`), NOT WHAT THE BOXES HOLD.
 *  - No figure or no source: note '' and no chip (the card already asks). The year's first payslip says Year to Date
 *    starts fresh — and "you can leave these blank" only while nothing reads the boxes.
 *  - Used here: "✓ in use", green.
 *  - Straight after the source and NOT used: why, and "not in use", orange — figures that could not be used.
 *  - From the year's LAST payslip: no later payslip uses them for tax (never name April's). The chip is the premium's
 *    or none — never orange, as nothing is wrong.
 *  - ON THE SOURCE PAYSLIP ITSELF: they are for the next one — "→ your 15 Jan payslip" (owner decision), never the
 *    orange "not in use", which members read as "it didn't work".
 *  - Anywhere else: "not in use", naming the payslip that uses them, and the one to copy from wherever the take-home
 *    line would ask (`ytdUpdateFrom`). Under an each-payslip-alone code NO payslip uses them, and every one says so.
 * FOR THE PREMIUM. One answer for EVERY payslip of the year: the year's SAVED choice (`premiumSource`,
 * paycalc-hpp-rough.js), never the boxes. Whether the rough estimate has anything to READ is the Taxable Pay box alone
 * (`hasTaxablePay`), never "either box", or with only Tax Paid typed it would claim to be used.
 * No "sharpen" in the words here: each says what is used where.
 * @param {{ p: Period, ty: { label: string, first: number, last?: number }, src: number, hasFigures: boolean,
 *           inUse?: boolean, taxCode?: string, misfit?: boolean, now?: Date, firstPNum?: number,
 *           premiumSource?: 'hours'|'ytd'|'exact'|'unknown'|null, hasTaxablePay?: boolean }} a
 *   `premiumSource` — null when not known (the page cannot price), which says nothing.
 *   `hasTaxablePay` — the Taxable Pay box holds a figure above £0
 * @returns {{ note: string, noteLive: boolean, chip: string, chipTone: ''|'good'|'warn'|'plain', chipLive: boolean,
 *             premium: 'used'|'not-used', premiumNote: string, premiumLive: boolean }}
 *   `premiumLive` — the premium reads a Taxable Pay that is there: its line is green
 */
export function ytdAnchorStatus({ p, ty, src, hasFigures, inUse = false, taxCode = '', misfit = false, now = new Date(), firstPNum = _firstEmployed(), premiumSource = null, hasTaxablePay = false }) {
  const premium = premiumSource === 'ytd' ? 'used' : 'not-used';
  const premiumReads = premium === 'used' && hasTaxablePay;
  const tax = _ytdTaxStatus({ p, ty, src, hasFigures, inUse, taxCode, misfit, now, firstPNum }, premiumReads, premium === 'used');
  return { ...tax, chipLive: tax.chipTone === 'good', premium, premiumNote: _ytdPremiumNote(ty, premiumSource, hasTaxablePay),
    premiumLive: premiumReads };
}

/** "For your tax": the note and the chip (`ytdAnchorStatus` says which, and why).
 *  @param {{ p: Period, ty: { label: string, first: number, last?: number }, src: number, hasFigures: boolean,
 *            inUse: boolean, taxCode: string, misfit: boolean, now: Date, firstPNum: number }} a
 *  @param {boolean} premiumReads  the premium's rough estimate reads a Taxable Pay that is there
 *  @param {boolean} premiumWants  the year's premium is set to the rough estimate
 *  @returns {{ note: string, noteLive: boolean, chip: string, chipTone: ''|'good'|'warn'|'plain' }} */
function _ytdTaxStatus({ p, ty, src, hasFigures, inUse, taxCode, misfit, now, firstPNum }, premiumReads, premiumWants) {
  const srcP = src ? periodByNum(src) : null;
  /** @type {{ note: string, noteLive: boolean, chip: string, chipTone: ''|'good'|'warn'|'plain' }} */
  const quiet = { note: '', noteLive: false, chip: '', chipTone: '' };
  // "You can leave these blank" only where nothing reads them.
  if (periodInTaxYear(p, ty) <= 1) return { ...quiet, note: `This is the first payslip of ${ty.label} — Year to Date starts fresh in April, so `
    + (hasFigures || premiumWants ? 'nothing here is used for this payslip’s tax.' : 'you can leave these blank.') };
  if (!srcP || !hasFigures) return quiet;
  if (inUse) return { note: '<span aria-hidden="true">✓</span> Used on this payslip. Copy them again from each new payslip.', noteLive: true, chip: '✓ in use', chipTone: 'good' };
  const from = `your <strong>${fdShort(srcP.payday)} payslip</strong> (P${payslipPeriodNum(srcP)})`;
  const unused = (/** @type {string} */ note) => ({ ...quiet, note, chip: 'not in use', chipTone: /** @type {'warn'} */ ('warn') });
  const code = readTaxCode(taxCode), eachAlone = code.nonCumulative;
  const aloneNote = `Your Year to Date figures are from ${from}, but a tax code ending in W1, M1 or X works out each payslip on its own, so these figures are not used.`;
  // Never "the standard method": a term the member has no way to know.
  if (p.num === src + 1) return unused(eachAlone
    ? aloneNote
    : misfit
      // The code in Your Settings or the source payslip may be wrong (owner decision). The source is named first,
      // because it is on this card; the Income Tax line carries the two figures.
      ? `Your Year to Date figures are from ${from}, but they don’t fit your tax code, so this payslip’s tax is worked out from this payslip alone. Check they came from that payslip, and that the code in Your Settings is the one printed on it.`
      : `Your Year to Date figures are from ${from} — fill in both <strong>Taxable Pay</strong> and <strong>Tax Paid</strong> to use them on this payslip’s tax.`);
  // The year's last payslip: April starts Year to Date again, so no payslip takes them for tax.
  if (ty.last !== undefined && periodInTaxYear(srcP, ty) >= ty.last - ty.first + 1) {
    return { ...quiet, note: `Your Year to Date figures are from ${from}, the last payslip of ${ty.label}, so no later payslip uses them for tax — Year to Date starts again in April.`,
      ...(premiumReads ? { chip: '✓ for the premium', chipTone: 'good' } : {}) };
  }
  const nextP = periodByNum(src + 1);
  const nextName = nextP ? `your <strong>${fdShort(nextP.payday)} payslip</strong>` : 'the payslip straight after it';
  if (p.num === src && eachAlone) return unused('Copied from this payslip — but a tax code ending in W1, M1 or X works out each payslip on its own, so no payslip uses them for tax.');
  // Under such a code NO payslip uses them, so none may say another one does.
  if (eachAlone) return unused(aloneNote);
  if (p.num === src && nextP) return { ...quiet, note: `Copied from this payslip — used on ${nextName}, the next one.`, chip: `→ your ${fdShort(nextP.payday)} payslip`, chipTone: 'plain' };
  // ytdUpdateFrom is the take-home line's WHOLE rule, so the card never offers figures the line stays quiet about,
  // nor another payslip. Only one NEWER than the source: an older one would replace good figures with stale ones.
  const copyP = ytdUpdateFrom({ p, ty, src, inUse, taxCode, recognised: code.recognised, misfit, now, firstPNum });
  const upd = copyP && copyP.num > src
    ? ` To use them on this one, copy the figures from your <strong>${fdShort(copyP.payday)} payslip</strong> (P${payslipPeriodNum(copyP)}).`
    : '';
  return unused(`Your Year to Date figures are from ${from}, so they’re used only on ${nextName}. This payslip’s tax is worked out from this payslip alone.${upd}`);
}

/** "For the premium": whether the year's Holiday Pay Premium reads this Taxable Pay ('' when the source is not known).
 *  @param {{ label: string }} ty @param {string|null} source @param {boolean} hasTaxablePay */
function _ytdPremiumNote(ty, source, hasTaxablePay) {
  if (source === 'ytd') return hasTaxablePay
    ? `<span aria-hidden="true">✓</span> Used by your ${ty.label} rough estimate of the Holiday Pay Premium, which reads the <strong>Taxable Pay</strong> above.`
    : `Your ${ty.label} Holiday Pay Premium is set to the rough estimate, which reads the <strong>Taxable Pay</strong> above — copy it from your payslip.`;
  if (source === 'hours') return `Not used: your ${ty.label} Holiday Pay Premium is worked out from your payslips in the calculator.`;
  if (source === 'exact') return `Not used: your ${ty.label} Holiday Pay Premium is the figure you typed in.`;
  return '';
}

/**
 * Fill the Year to Date "From which payslip?" selector (`ytdSourceOffered`), newest first. Rebuilding clears the
 * selection; the caller re-applies the stored source.
 * @param {{ first:number, last:number }} ty
 */
export function buildYtdSourceSelect(ty) {
  const sel = document.getElementById('ytdSrcSelect');
  if (!sel) return;
  const paid = visiblePeriods()
    .filter((/** @type {Period} */ p) => ytdSourceOffered(p, ty))
    .reverse();
  // Short: a longer placeholder truncates at 390px.
  _populatePeriodSelect(sel, paid, { placeholder: 'Choose a payslip' });
}

/**
 * Fill the back-pay "paid in" selector, within the award's own tax year (`minPNum`/`maxPNum`), so a cross-year
 * selection cannot survive a year switch. Rebuilding clears the selection; callers re-select afterwards.
 * @param {number} [minPNum=0]
 * @param {number} [maxPNum=Infinity]
 */
export function buildBackPayPeriodSelect(minPNum = 0, maxPNum = Infinity) {
  const sel = document.getElementById('backPayPeriod');
  if (!sel) return;
  const periods = visiblePeriods().filter((/** @type {Period} */ p) => p.num >= minPNum && p.num <= maxPNum);
  _populatePeriodSelect(sel, periods, { placeholder: 'Choose the payslip it lands on' });
}

// ── TAX YEAR TABS ── The coordinator's `onPeriodChange` is passed in: importing it would be a cycle.

/** Highlight the tax-year tab of the period on screen. */
export function updateTyTabs() {
  const pNum = currentPeriodNum();
  const offset = offsetOf(pNum);
  CONFIG.TAX_YEARS.forEach((ty, i) => {
    const tab = document.getElementById(`tyTab${i}`);
    if (!tab) return;
    const active = offset >= ty.first && offset <= ty.last;
    tab.classList.toggle('active', active);
    if (active) tab.setAttribute('aria-current', 'true');
    else tab.removeAttribute('aria-current');
  });
}

/**
 * WHERE A TAX-YEAR TAB LANDS — it keeps your place:
 *  1. The CURRENT tax year opens on today's payslip, as the page itself does.
 *  2. Any other year opens on the payslip at the SAME PLACE in its year (the 10th → the 10th), counted over the year's
 *     WHOLE grid.
 *  3. CLAMPED: a place past that year's last payslip takes its last; one before the member's first viewable payslip
 *     (`floor`) takes that.
 *  4. The year already on screen moves nothing.
 *  5. EARLY APRIL: while the current year's FIRST payslip is still to be paid, the year before opens on its LAST — the
 *     one just paid — not on its first, a year stale (owner decision).
 *  6. NEXT YEAR, before it begins, opens on its FIRST payslip, the next one to come.
 * Pure; `jumpToTaxYear` wires it.
 * @param {{ periods: Period[], fromNum: number, fromTy: { first: number, last: number }|undefined,
 *           toTy: { first: number, last: number }, todayNum: number, floor?: number }} a
 * @returns {number|null} the payslip to open, or null where the year holds none the member may view
 */
export function taxYearTabTarget({ periods, fromNum, fromTy, toTy, todayNum, floor = -Infinity }) {
  const target = periodsInTaxYear(toTy, periods);
  const viewable = target.filter(p => p.num >= floor);
  if (!viewable.length) return null;
  if (target.some(p => p.num === fromNum)) return fromNum;                          // 4
  if (viewable.some(p => p.num === todayNum)) return todayNum;                     // 1
  const fromYear = fromTy ? periodsInTaxYear(fromTy, periods) : [];
  if (fromTy && fromYear[0]?.num === todayNum && toTy.last + 1 === fromTy.first) return viewable[viewable.length - 1].num;   // 5
  if (todayNum && viewable[0].num > todayNum) return viewable[0].num;                            // 6
  const place = fromYear.findIndex(p => p.num === fromNum);
  const landed = target[Math.min(Math.max(place, 0), target.length - 1)];         // 2, 3: the year's last
  return landed.num >= floor ? landed.num : viewable[0].num;                       // 3: the first viewable
}

/**
 * TODAY'S PAYSLIP, AS THE PAGE MEANS IT — the first VISIBLE payslip still to be paid, else the last visible. Read LIVE,
 * every time: ONE source for the opening payslip, the ● / 📍 "Back to this pay period" and the current-year tab, so a
 * page left open past a payday cannot send them to different payslips. Visible, not `todaysPeriodNum`: a starter added
 * ahead of their start has no payslip for today.
 * @param {Date} [now]
 * @returns {number}
 */
export function todaysVisiblePeriodNum(now = new Date()) {
  const periods = visiblePeriods();
  const upcoming = periods.find((/** @type {Period} */ p) => p.payday > now);
  return upcoming ? upcoming.num : periods[periods.length - 1].num;
}

/**
 * Move to a tax year, keeping the payslip's place (`taxYearTabTarget`).
 * @param {number}   tyIndex       Index into CONFIG.TAX_YEARS.
 * @param {Function} onPeriodChange Coordinator callback.
 */
export function jumpToTaxYear(tyIndex, onPeriodChange) {
  const toTy = CONFIG.TAX_YEARS[tyIndex];
  if (!toTy) return;
  const fromNum = currentPeriodNum();
  const fromTy = CONFIG.TAX_YEARS.find(ty => offsetOf(fromNum) >= ty.first && offsetOf(fromNum) <= ty.last);
  const num = taxYearTabTarget({ periods: getPeriods(), fromNum, fromTy, toTy, todayNum: todaysVisiblePeriodNum(), floor: getEarliestVisiblePNum() });
  if (num == null || num === fromNum) return;
  _setSelectPeriod(document.getElementById('periodSelect'), num);
  onPeriodChange();
}

/** @param {Function} onPeriodChange Coordinator callback. */
export function prevPeriod(onPeriodChange) {
  const sel     = /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect'));
  const periods = visiblePeriods();
  const idx     = periods.findIndex((/** @type {Period} */ x) => x.num === +sel.value);
  if (idx > 0) { _setSelectPeriod(sel, periods[idx - 1].num); onPeriodChange(); }
}

/** @param {Function} onPeriodChange Coordinator callback. */
export function nextPeriod(onPeriodChange) {
  const sel     = /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect'));
  const periods = visiblePeriods();
  const idx     = periods.findIndex((/** @type {Period} */ x) => x.num === +sel.value);
  if (idx < periods.length - 1) { _setSelectPeriod(sel, periods[idx + 1].num); onPeriodChange(); }
}

/**
 * Whether Year to Date figures can move the tax under `taxCode` at all: never a non-cumulative code (W1, M1, X) or NT,
 * nor a FLAT-RATE code (BR, D0, D1 and the Scottish ones), which takes the same share of every pound.
 * @param {string} taxCode @returns {boolean}
 */
function ytdMovesTax(taxCode) {
  const read = readTaxCode(taxCode);   // as computeTax reads it, so the two cannot disagree about one
  return !read.nonCumulative && read.base !== 'NT' && !/^(S?BR|S?D[01]|SD[23])$/.test(read.base);
}

/**
 * Whether copying the Year to Date figures off payslip `p` can bring the NEXT estimate closer (the payslip check's
 * advice, paycalc-check-html.js): only while the tax year has a payslip after `p`, as a year's first never uses them.
 * @param {Period|null|undefined} p @param {{ last: number }} ty @param {string} taxCode @returns {boolean}
 */
export function ytdHelpsNextPayslip(p, ty, taxCode) {
  return !!p && p.num < lastPNumOf(ty) && ytdMovesTax(taxCode);
}

/**
 * The payslip whose Year to Date figures would sharpen `p`'s estimate, or null (owner decision) — asked only where
 * copying them changes THIS estimate:
 *  - never for a code they cannot move (`ytdMovesTax`);
 *  - never for an unrecognised code (`recognised`): Year to Date makes a wrong code WORSE;
 *  - never while they do not fit the code (`misfit`; owner decision) — the card says what to check;
 *  - never while IN USE, or sourced from this payslip or later;
 *  - never where `ytdCopyFrom` has none to name.
 * @param {{ p: Period|null|undefined, ty: { first: number }, src: number, inUse: boolean, taxCode: string,
 *           recognised?: boolean, misfit?: boolean, now?: Date, firstPNum?: number }} a
 * @returns {Period|null} the period to copy the figures from, or null
 */
export function ytdUpdateFrom({ p, ty, src, inUse, taxCode, recognised = true, misfit = false, now = new Date(), firstPNum = _firstEmployed() }) {
  if (!p || !ytdMovesTax(taxCode)) return null;
  if (recognised === false) return null;
  if (misfit) return null;
  if (inUse || (src && src >= p.num)) return null;
  return ytdCopyFrom({ p, ty, now, firstPNum });
}

/**
 * The payslip before `p`, whose Year to Date figures would sharpen its estimate — or null: `p` already paid (the year
 * keeps ONE pair, and an older one would undo the estimate awaited), the tax year's first payslip, one from before the
 * member started, or one not yet in hand. The ONE rule behind the take-home line (`ytdUpdateFrom`) and the source a
 * re-typed pair moves to (`ytdSourceAfterRetype`), so the payslip named is the payslip recorded.
 * @param {{ p: Period|null|undefined, ty: { first: number }, now: Date, firstPNum: number }} a
 * @returns {Period|null}
 */
function ytdCopyFrom({ p, ty, now, firstPNum }) {
  const prevP = p ? periodByNum(p.num - 1) : null;
  if (!prevP) return null;
  // (a `prevP` exists only when `p` does)
  if (/** @type {Period} */ (p).num < _todayAt(now).today) return null;
  if (/** @type {Period} */ (p).num <= firstPNumOf(ty)) return null;
  if (prevP.num < firstPNum) return null;
  return payslipMayBeInHand(prevP, now) ? prevP : null;
}
