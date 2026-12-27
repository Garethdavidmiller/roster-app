// @ts-check
/**
 * paycalc-check.js — "Check Your Payslip", the rules: what the payslip should say line by line, which question
 * comes next, and what an answer means. PURE. The words and markup are paycalc-check-html.js, the taps and what they write
 * paycalc-check-card.js; paycalc-price-and-paint.js hands the figures in.
 *
 * 1. THE APP SAYS WHAT THE PAYSLIP SHOULD SAY; the member answers Same or Different (owner). Nobody types a figure that is right.
 * 2. THE BANK, THEN THE HALF. "Credited to Bank" the same ends it. Different, "Pay And Allowance Totals" says which half to walk.
 * 3. AN ANSWER BELONGS TO THE FIGURE IT WAS GIVEN FOR: a line whose figure moves is asked again; the rest stand.
 * 4. WHAT THE PAYSLIP SAYS IS KEPT WITH IT, in the five fields it always had (`KEPT_FIELD`): "Same" keeps the figure shown, and a
 *    take-home typed in the older box answers the first question. The hours lines' answers last until the page is left.
 * 5. IT COULD BE EITHER, AND THE MEMBER SAYS WHICH (owner): a shift missed or wrong in the calendar or on this page, or a mistake
 *    on the payslip. The payslip's hours change this page; the member's own are kept, the figures worked out on the payslip's
 *    (`slip`), and they are helped to ask. Never a nudge to delete hours somebody worked.
 * 6. ONLY LINES SEEN ON A PAYSLIP ARE NAMED (paycalc.md → Payslip line names); anything else is "a line that isn't here". There are two
 *    kinds of payslip, so once the bank differs it asks which, and says that one's names (paycalc-check-names.js).
 * 7. A DIFFERENCE IS INFORMATION: nothing is red (owner).
 */

import { HM_PAIRS } from './paycalc-format.js';
import { shownPennies as pennies } from './paycalc-calc.js';

/** @typedef {'pay'|'ded'} Half */
/** @typedef {{ k: string, half: Half, name: string, hours?: true }} CheckLine  `hours`: its figure is an Hours row's */

/** The payslip's lines in the order it prints them, by the names on the one with no Hours column; `other` and `bp`, with none on record, by this page's. `sl` is
 *  a plan and a Postgraduate Loan together. @type {readonly CheckLine[]} */
export const LINES = Object.freeze([
  { k: 'basic',   half: 'pay', name: 'Basic Pay' },
  { k: 'sat',     half: 'pay', name: 'Ord Basic Pay @1.25', hours: true },
  { k: 'bh',      half: 'pay', name: 'Bank Holiday Rostered 1.25', hours: true },
  { k: 'bhOt',    half: 'pay', name: 'Bank Holiday Overtime 1.25', hours: true },
  { k: 'box',     half: 'pay', name: 'Bank Holiday Overtime 3.0', hours: true },
  { k: 'london',  half: 'pay', name: 'London Allowance' },
  { k: 'ot',      half: 'pay', name: 'Overtime 1.25', hours: true },
  { k: 'rdw',     half: 'pay', name: 'RDW 1.25', hours: true },
  { k: 'sun',     half: 'pay', name: 'RDW Sun 1.5', hours: true },
  { k: 'bp',      half: 'pay', name: 'Pay rise back pay' },
  { k: 'hpp',     half: 'pay', name: 'Holiday Pay Premium' },
  { k: 'other',   half: 'pay', name: 'The line you added' },
  { k: 'pension', half: 'pay', name: 'Smart RPS CR Scheme' },
  { k: 'tax',     half: 'ded', name: 'Tax' },
  { k: 'ni',      half: 'ded', name: 'NI - A' },
  { k: 'sl',      half: 'ded', name: 'Student Loans' },
]);
/** @param {string} k @returns {CheckLine|undefined} */
export const lineOf = k => LINES.find(l => l.k === k);

/** The saved field each kept answer lives in (rule 4), by its question. */
export const KEPT_FIELD = Object.freeze({ bank: 'actualNet', total: 'actualGross', pension: 'actualPension', tax: 'actualTax', ni: 'actualNi' });

/** How far a kept figure may sit and still be "the same", in £: payroll's own rounding on the tax, and so the bank; to the penny on
 *  the pension, a setting to be proved right (owner). */
const ROOM = Object.freeze({ bank: 2, tax: 2, pension: 0.005 });
/** What a payslip's own rounding comes to: it rounds each week's line, this page each total. */
export const PENCE = 0.05;

/**
 * Every line's figure for one pricing: `money` by line, with `total` ("Pay And Allowance Totals") and `net` ("Credited to
 * Bank"), and `hours` for the lines that print them.
 * @typedef {{ money: Record<string, number>, hours: Record<string, number> }} CheckFigures
 */

/**
 * The payslip's lines, from the page's own pricing. Peer Training prints as extra Basic Pay; the pension among the pay, a minus.
 * @param {{ parts: ReturnType<typeof import('./paycalc-calc.js').payslipGross>,
 *   inputs: ReturnType<typeof import('./paycalc-calc.js').takeHomeInputs>,
 *   priced: ReturnType<typeof import('./paycalc-calc.js').pricePayslip>, peerDays: number, other: number }} a
 * @returns {CheckFigures}
 */
export function checkFigures({ parts, inputs, priced, peerDays, other }) {
  const money = {
    basic: parts.gBasicNorm + parts.gPeer, sat: parts.gBasicSat, bh: parts.gBankHol, bhOt: parts.gBhOt, box: parts.gBoxing,
    london: parts.london, ot: parts.gOvertime, rdw: parts.gRdw, sun: parts.gSunday,
    bp: inputs.bpThisPeriod, hpp: inputs.hppForPeriod, other,
    pension: -Math.min(inputs.pension, Math.max(0, inputs.grossWithBp)),
    total: priced.sacGross, tax: priced.tax, ni: priced.ni, sl: priced.sl, net: priced.net,
  };
  return {
    money: Object.fromEntries(Object.entries(money).map(([k, v]) => [k, pennies(v)])),
    hours: { basic: parts.nonBhNorm + peerDays * 2, sat: parts.satCapped, bh: parts.bhCapped, bhOt: parts.bhOtHrs, box: parts.bHrs,
      ot: parts.oHrs, rdw: parts.rHrs, sun: parts.sHrs },
  };
}

/**
 * One payslip's check in progress, held for as long as the page is open.
 *  - `said`: each answer with the figure it was given for (rule 3). `skip`: a different line the member carried on past.
 *  - `slip`: the MINUTES the payslip shows where the member says their own are right (rule 5), by category.
 *  - `moved`: £ the payslip pays differently on a line with no box of its own, carried in "Any other payslip adjustment",
 *    which holds `carried` while it is so. Not kept past a reload, so money already in that box is asked about before more is
 *    moved, or the same difference is taken twice; `apart`: the lines it was said not to be for.
 *  - `open`: the line opened by hand. `extra`: a line the payslip has and the estimate does not. `codeOk`: the tax code the
 *    member says is right.
 *  - `changes`: what this check has changed on the page, one a thing, with what it was before the first (`from`; `cat` and `mins`: an Hours row, and what it is now). `note` says the last one over the question it asks again, at the
 *    take-home it was said of (`at`); `undo` puts it back.
 * @typedef {{ said: Record<string, { said: 'same'|'diff', fig: number }>, skip: Record<string, boolean>, slip: Record<string, number>,
 *   moved: Record<string, number>, carried: number, apart: Record<string, boolean>, open: string|null, extra: string|null, codeOk: string,
 *   changes: { name: string, from: string|number|boolean, now: string, cat?: string, mins?: number }[], note: string, at: number, undo: (() => void)|null }} Check
 */
/** @returns {Check} */
export const newCheck = () => ({ said: {}, skip: {}, slip: {}, moved: {}, carried: 0, apart: {}, open: null, extra: null, codeOk: '',
  changes: [], note: '', at: 0, undo: null });

/**
 * The answer standing for one question, or null: what was said about this very figure, else what is kept for the payslip
 * (rules 3, 4).
 * @param {string} k @param {number} fig @param {Check} check @param {Record<string, number|null>} kept
 * @returns {'same'|'diff'|null}
 */
export function answerFor(k, fig, check, kept) {
  const said = check.said[k];
  if (said && Math.abs(said.fig - fig) < 0.005) return said.said;
  const held = kept[k];
  if (held == null) return null;
  return Math.abs(held - Math.abs(fig)) <= (/** @type {Record<string, number>} */ (ROOM)[k] ?? PENCE) + 1e-9 ? 'same' : 'diff';
}

/**
 * Drop what no longer holds because the member changed the page by hand: a dispute the page now agrees with, money the
 * adjustment box no longer carries, and words about a take-home that has moved on: a change put back by hand was not
 * "the difference", and saying so sent the member to alter their calendar.
 * @param {Check} check @param {{ mine: CheckFigures, net: number }} now  `net`: the figure the check shows
 */
export function dropStale(check, { mine, net }) {
  for (const [cat, mins] of Object.entries(check.slip)) if (Math.round((mine.hours[cat] ?? 0) * 60) === mins) delete check.slip[cat];
  if (Math.abs(mine.money.other - check.carried) >= 0.005) check.moved = {};
  if ((check.note || check.changes.length) && Math.abs(net - check.at) >= 0.005) Object.assign(check, { note: '', undo: null, changes: [] });
}

/** Money moved onto a line with no box of its own (`moved`) is shown there, not on "The line you added".
 *  @param {CheckFigures} f @param {Record<string, number>} moved @returns {CheckFigures} */
export function asShown(f, moved) {
  const money = { ...f.money };
  for (const [k, by] of Object.entries(moved)) { money[k] = pennies(money[k] + by); money.other = pennies(money.other - by); }
  return { money, hours: f.hours };
}

/**
 * @typedef {{ line: CheckLine, money: number, hours: number|null, answer: 'same'|'diff'|null, now: boolean }} CheckRow
 * @typedef {{ step: 'bank'|'kind'|'total'|'lines'|'done', half: Half, net: number, total: number, keptNet: number|null,
 *   answers: { bank: 'same'|'diff'|null, total: 'same'|'diff'|null }, rows: CheckRow[], now: string|null, absent: CheckLine[],
 *   disputes: string[] }} CheckView
 *   `rows` — the half being walked, each with a figure; `now` — the line asked about, null when none is left; `absent` — lines this
 *   payslip could carry that the estimate has none of; `disputes` — the categories kept against the payslip
 */

/**
 * Where the check stands: a function of the figures and the answers alone, so the page can be drawn again at any time.
 * @param {{ figures: CheckFigures, check: Check, kept: Record<string, number|null>, hasBh: boolean, hasBox: boolean, hasHpp: boolean, hasBp: boolean, kind: import('./paycalc-check-names.js').PayslipKind }} a
 *   hasHpp, hasBp — this is the payslip that carries the premium, or the pay rise's lump: their cards fill in that payslip's alone
 *   figures — on the payslip's own hours where the two disagree (`slip`), before `moved`
 * @returns {CheckView}
 */
export function checkView({ figures, check, kept, hasBh, hasBox, hasHpp, hasBp, kind }) {
  const f = asShown(figures, check.moved);
  const { net, total } = f.money;
  const answers = { bank: answerFor('bank', net, check, kept), total: answerFor('total', total, check, kept) };
  const half = /** @type {Half} */ (answers.total === 'same' ? 'ded' : 'pay');
  const step = answers.bank === 'same' ? 'done' : answers.bank === null ? 'bank' : !kind ? 'kind' : answers.total === null ? 'total' : 'lines';
  const ofHalf = LINES.filter(l => l.half === half);
  const shows = (/** @type {CheckLine} */ l) => ['basic', 'tax', 'ni'].includes(l.k) || f.money[l.k] !== 0 || (f.hours[l.k] ?? 0) > 0 || check.extra === l.k || l.k in check.slip;
  const rows = ofHalf.filter(shows).map(line => ({ line, money: f.money[line.k], hours: line.k in f.hours ? f.hours[line.k] : null,
    answer: answerFor(line.k, f.money[line.k], check, kept), now: false }));
  const open = rows.find(r => r.line.k === check.open) ?? rows.find(r => r.answer === null || (r.answer === 'diff' && !check.skip[r.line.k]));
  if (open && step === 'lines') open.now = true;
  /** @type {Record<string, boolean>} */ const only = { other: false, box: hasBox, bh: hasBh, bhOt: hasBh, hpp: hasHpp, bp: hasBp };
  const possible = (/** @type {CheckLine} */ l) => only[l.k] ?? true;
  return { step, half, net, total, keptNet: kept.bank, answers, rows, now: open && step === 'lines' ? open.line.k : null,
    absent: ofHalf.filter(l => !shows(l) && possible(l)), disputes: Object.keys(check.slip) };
}

/**
 * The calendar's days behind an hours line, one entry for each of the payslip's own lines: it prints one a week, dated the
 * SATURDAY that week ended. Null when a day's hours are the calendar's default rather than a record (paycalc.md invariant 1):
 * the member would look for a figure nobody worked.
 * @param {readonly { date: Date, type: string, mins: number, guessed: boolean }[]} days  the engine's (RosterSuggestion)
 * @param {string} cat
 * @returns {{ week: Date, days: Date[], mins: number }[]|null}
 */
export function calendarWeeks(days, cat) {
  const mine = days.filter(d => d.type === cat);
  if (mine.some(d => d.guessed)) return null;
  /** @type {Map<number, { week: Date, days: Date[], mins: number }>} */ const weeks = new Map();
  for (const { date, mins } of mine) {
    const week = new Date(date.getFullYear(), date.getMonth(), date.getDate() + (6 - date.getDay()), 12);
    const w = weeks.get(week.getTime()) ?? { week, days: [], mins: 0 };
    w.days.push(date); w.mins += mins;
    weeks.set(week.getTime(), w);
  }
  return [...weeks.values()];
}

/** The two field ids of an Hours category. @param {string} cat */
export const hoursFields = cat => /** @type {{ hId: string, mId: string }} */ (HM_PAIRS.find(p => p.cat === cat));

/** An hours row's reader with the payslip's own figures in place of the form's, for the lines the member keeps (rule 5).
 *  @param {(hId: string, mId: string) => number} form @param {Record<string, number>} slip minutes by category */
export const hoursAsSlip = (form, slip) => (/** @type {string} */ hId, /** @type {string} */ mId) => {
  const cat = HM_PAIRS.find(p => p.hId === hId)?.cat ?? '';
  return cat in slip ? slip[cat] / 60 : form(hId, mId);
};
