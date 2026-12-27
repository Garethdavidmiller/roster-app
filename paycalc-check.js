// @ts-check
/**
 * paycalc-check.js — "Check Your Payslip", the rules: what the payslip should say line by line, which question
 * comes next, and what an answer means. PURE. The words and markup are paycalc-check-html.js, the taps and what they write
 * paycalc-check-card.js; paycalc-price-and-paint.js hands the figures in.
 *
 * 1. THE APP SAYS WHAT THE PAYSLIP SHOULD SAY; the member answers Same or Different (owner). Nobody types a figure that is right.
 * 2. THE BANK, THEN THE HALF. "Credited to Bank" the same ends it. Different, "Pay And Allowance Totals" says which half to walk. With no
 *    Year to Date figures in use (`rough`) the PAY BEFORE TAX IS ASKED FIRST (owner, 27 Dec 2026): the tax alone made a right payslip
 *    look different to most people. A January payslip's premium comes before either: an estimate of it is rarely within £2.
 * 3. AN ANSWER BELONGS TO THE FIGURE IT WAS GIVEN FOR: a line whose figure moves is asked again; the rest stand.
 * 4. AN ANSWER IS KEPT AS WHAT IT WAS. "Same" is a JUDGEMENT, near enough: `MATCH_FIELD` keeps the figure it was said of, and no word
 *    calls that figure theirs. Only an amount typed off the payslip goes in the five fields it always had (`KEPT_FIELD`); until v31.50
 *    "Same" went there too, so one found there is never called theirs either. WHAT IS TO BE ASKED ABOUT is kept in `ASK_FIELD`, with no £
 *    (`askText`). The hours lines' other answers last until the page is left.
 * 5. IT COULD BE EITHER, AND THE MEMBER SAYS WHICH (owner): a shift missed or wrong in the calendar or on this page, or a mistake
 *    on the payslip. The payslip's hours change this page; the member's own are kept, the figures worked out on the payslip's
 *    (`slip`), and they are helped to ask. Never a nudge to delete hours somebody worked.
 * 6. ONLY LINES SEEN ON A PAYSLIP ARE NAMED (paycalc.md → Payslip line names); anything else is "a line that isn't here". There are two
 *    kinds of payslip, so once the bank differs it asks which, and says that one's names (paycalc-check-names.js).
 * 7. A DIFFERENCE IS INFORMATION: nothing is red (owner).
 * 8. A MATCH IS NOT AN ALL-CLEAR: a shift missing from both agrees with itself. Every good end lists what was counted and asks what is not.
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

/** The saved field each amount typed off the payslip lives in (rule 4), by its question: the five whose answers are kept. */
export const KEPT_FIELD = Object.freeze({ bank: 'actualNet', total: 'actualGross', pension: 'actualPension', tax: 'actualTax', ni: 'actualNi' });

/** The saved field of what was said to be the same, and its box (rule 4). */
export const MATCH_FIELD = 'matched';
/** What was, as it is saved: each question with this page's own figure then ("bank:3301.93 ni:209.80"). @param {Record<string, number>} matched */
export const matchText = matched => Object.entries(matched).map(([k, fig]) => `${k}:${fig.toFixed(2)}`).join(' ');
/** …and read back: only a question whose answer is kept. @param {unknown} text @returns {Record<string, number>} */
export const readMatch = text => Object.fromEntries((typeof text === 'string' ? text.split(' ') : []).map(w => /^([a-z]+):(\d+\.\d\d)$/.exec(w) ?? ['', '', ''])
  .filter(([, k]) => Object.hasOwn(KEPT_FIELD, k)).map(([, k, fig]) => [k, Number(fig)]));

/** The saved field of what is to be asked about, and its box (rule 4). */
export const ASK_FIELD = 'askAbout';
/** What is to be asked about, as it is saved: which of the two payslips it is, then the minutes the payslip shows for each line the member keeps their
 *  own of ("hours rdw:0 ot:300"; `hpp:0`, no premium on it). '' for nothing to ask. @param {Record<string, number>} slip @param {string} kind */
export const askText = (slip, kind) => { const lines = Object.entries(slip).map(([k, mins]) => `${k}:${mins}`); return lines.length ? [kind, ...lines].filter(Boolean).join(' ') : ''; };
/** …and read back: only a line this page has, with minutes that are a number. @param {unknown} text
 *  @returns {{ slip: Record<string, number>, kind: import('./paycalc-check-names.js').PayslipKind }} */
export function readAsk(text) {
  const words = typeof text === 'string' ? text.split(' ') : [];
  const lines = words.map(w => /^([a-zA-Z]+):(\d{1,5})$/.exec(w)).filter(m => m && (m[1] === 'hpp' || HM_PAIRS.some(p => p.cat === m[1])));
  return { slip: Object.fromEntries(lines.map(m => [/** @type {RegExpExecArray} */ (m)[1], Number(/** @type {RegExpExecArray} */ (m)[2])])),
    kind: words[0] === 'hours' || words[0] === 'plain' ? words[0] : '' };
}
/** The lines still to be asked about: hours only while the member's own differ from the payslip's, and a premium only where one is due.
 *  @param {Record<string, number>} slip @param {(cat: string) => number} own their minutes @param {boolean} premiumDue */
export const toAsk = (slip, own, premiumDue) => Object.keys(slip).filter(k => (k === 'hpp' ? premiumDue : own(k) !== slip[k]));

/** How far a kept figure may sit and still be "the same", in £: payroll's own rounding on the tax, and so the bank; to the penny on
 *  the pension, a setting to be proved right (owner). */
const ROOM = Object.freeze({ bank: 2, tax: 2, pension: 0.005 });
/** What a payslip's own rounding comes to: it rounds each week's line, this page each total. */
export const PENCE = 0.05;

/**
 * Every line's figure for one pricing: `money` by line, with `total` ("Pay And Allowance Totals") and `net` ("Credited to
 * Bank"), `hours` for the lines that print them, and `peer`, the days of Peer Training inside Basic Pay.
 * @typedef {{ money: Record<string, number>, hours: Record<string, number>, peer: number }} CheckFigures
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
    peer: peerDays,
    money: Object.fromEntries(Object.entries(money).map(([k, v]) => [k, pennies(v)])),
    hours: { basic: parts.nonBhNorm + peerDays * 2, sat: parts.satCapped, bh: parts.bhCapped, bhOt: parts.bhOtHrs, box: parts.bHrs,
      ot: parts.oHrs, rdw: parts.rHrs, sun: parts.sHrs },
  };
}

/**
 * One payslip's check in progress, held for as long as the page is open.
 *  - `said`: each answer with the figure it was given for (rule 3). `skip`: a different line the member carried on past.
 *  - `slip`: the MINUTES the payslip shows where the member says their own are right (rule 5), by category; `hpp`: 0, no premium on it.
 *    Kept with the payslip (`askText`).
 *  - `moved`: £ the payslip pays differently on a line with no box of its own, carried in "Any other payslip adjustment",
 *    which holds `carried` while it is so. Not kept past a reload, so money already in that box is asked about before more is
 *    moved, or the same difference is taken twice; `apart`: the lines it was said not to be for.
 *  - `open`: the line opened by hand. `extra`: a line the payslip has and the estimate does not. `codeOk`: the tax code the
 *    member says is right. `missing`: '' while they pick what neither has (rule 8), then its category.
 *  - `changes`: what this check has changed on the page, one a thing, with what it was before the first (`from`; `cat` and `mins`: an Hours row, and what it is now). `note` says the last one over the question it asks again, at the
 *    take-home it was said of (`at`); `undo` puts it back. `wrote`: every box they put something in, and what: one that holds something
 *    else since was changed by hand. `first`: that question has not been asked yet, so it is asked in full.
 * @typedef {{ said: Record<string, { said: 'same'|'diff', fig: number }>, skip: Record<string, boolean>, slip: Record<string, number>,
 *   moved: Record<string, number>, carried: number, apart: Record<string, boolean>, open: string|null, extra: string|null, missing: string|null, codeOk: string,
 *   changes: { name: string, from: string|number|boolean, now: string, cat?: string, mins?: number }[], wrote: Record<string, string|number|boolean>, note: string, first: boolean, at: number, undo: (() => void)|null }} Check
 */
/** @returns {Check} */
export const newCheck = () => ({ said: {}, skip: {}, slip: {}, moved: {}, carried: 0, apart: {}, open: null, extra: null, missing: null, codeOk: '',
  changes: [], wrote: {}, note: '', first: false, at: 0, undo: null });
/** A payslip's check as it was left, from what is kept: the lines to be asked about are asked no more. @param {Record<string, number>} slip @returns {Check} */
export const checkFrom = slip => ({ ...newCheck(), slip, skip: Object.fromEntries(Object.keys(slip).map(k => [k, true])) });

/**
 * The answer standing for one question, or null: what was said about this very figure, else what is kept for the payslip
 * (rules 3, 4). An amount off the payslip settles it either way. A match was only near enough, so theirs could be that far from it: a figure
 * up to twice as far out could still be the same, and is asked again.
 * @param {string} k @param {number} fig @param {Check} check @param {Record<string, number|null>} kept @param {Record<string, number>} [matched]
 * @returns {'same'|'diff'|null}
 */
export function answerFor(k, fig, check, kept, matched = {}) {
  const said = check.said[k];
  if (said && Math.abs(said.fig - fig) < 0.005) return said.said;
  const theirs = kept[k], held = theirs ?? matched[k];
  if (held == null) return null;
  const room = /** @type {Record<string, number>} */ (ROOM)[k] ?? PENCE, out = Math.abs(held - Math.abs(fig)) - 1e-9;
  return out <= room ? 'same' : theirs == null && out <= 2 * room ? null : 'diff';
}

/** A line's hours, in minutes. @param {CheckFigures} f @param {string} cat */
export const minsOn = (f, cat) => Math.round((f.hours[cat] ?? 0) * 60);

/**
 * Drop what no longer holds because the member changed the page by hand: a dispute the page now agrees with, money the
 * adjustment box no longer carries, and words about a take-home that has moved on: a change put back by hand was not
 * "the difference", and saying so sent the member to alter their calendar. A BOX CHANGED SINCE, at the same take-home (1190L to 1190T), is
 * by hand too: Undo would take what they typed away.
 * @param {Check} check @param {{ mine: CheckFigures, net: number, premiumKnown?: boolean, byHand?: boolean }} now  `net`: the figure the check shows; `premiumKnown`: the
 *   premium this payslip paid is on record; `byHand`: a box in `wrote` holds something else
 */
export function dropStale(check, { mine, net, premiumKnown = false, byHand = false }) {
  for (const [cat, mins] of Object.entries(check.slip)) if (cat === 'hpp' ? premiumKnown : minsOn(mine, cat) === mins) delete check.slip[cat];
  if (Math.abs(mine.money.other - check.carried) >= 0.005) check.moved = {};
  if ((check.note || check.changes.length) && (byHand || Math.abs(net - check.at) >= 0.005)) Object.assign(check, { note: '', undo: null, changes: [], wrote: {} });
}

/** Money moved onto a line with no box of its own (`moved`) is shown there, not on "The line you added".
 *  @param {CheckFigures} f @param {Record<string, number>} moved @returns {CheckFigures} */
export function asShown(f, moved) {
  const money = { ...f.money };
  for (const [k, by] of Object.entries(moved)) { money[k] = pennies(money[k] + by); money.other = pennies(money.other - by); }
  return { ...f, money };
}

/**
 * @typedef {{ line: CheckLine, money: number, hours: number|null, answer: 'same'|'diff'|null, now: boolean }} CheckRow
 * @typedef {{ step: 'hpp'|'bank'|'kind'|'total'|'lines'|'done', half: Half, net: number, total: number, keptNet: number|null, matchedNet: number|null,
 *   answers: { bank: 'same'|'diff'|null, total: 'same'|'diff'|null }, rows: CheckRow[], now: string|null, absent: CheckLine[],
 *   disputes: string[], halfway: boolean, rough: boolean, kinds: string[] }} CheckView
 *   `rows` — the half being walked, each with a figure; `now` — the line asked about, null when none is left; `absent` — lines this
 *   payslip could carry that the estimate has none of; `disputes` — the lines kept against the payslip; `halfway` — the pay before tax is the same and
 *   the bank still to ask, which is an end for anyone who stops there; `rough` — the tax is; `kinds` — the hours lines this payslip could have;
 *   `keptNet`, `matchedNet` — the take-home on record: what was typed, else what it matched at (rule 4)
 */

/**
 * Where the check stands: a function of the figures and the answers alone, so the page can be drawn again at any time.
 * @param {{ figures: CheckFigures, check: Check, kept: Record<string, number|null>, matched?: Record<string, number>, hasBh: boolean, hasBox: boolean, premium: CheckPremium, hasBp: boolean, rough: boolean,
 *   kind: import('./paycalc-check-names.js').PayslipKind }} a
 *   premium, hasBp — null, or false, on any payslip but the one that carries it: their cards fill in that payslip's alone
 *   rough — no Year to Date figures behind the tax (rule 2)
 *   figures — on the payslip's own hours where the two disagree (`slip`), before `moved`
 * @typedef {{ estimate: number, actual: number|null }|null} CheckPremium  this page's estimate of it, 0 for none, and what the payslip paid once that is on record
 * @returns {CheckView}
 */
export function checkView({ figures, check, kept, matched = {}, hasBh, hasBox, premium, hasBp, rough, kind }) {
  const f = asShown(figures, check.moved);
  const { net, total } = f.money;
  const answers = { bank: answerFor('bank', net, check, kept, matched), total: answerFor('total', total, check, kept, matched) };
  const disputes = toAsk(check.slip, () => -1, !!premium?.estimate);   // hours that agree now have left `slip` already (dropStale)
  const half = /** @type {Half} */ (answers.total === 'same' ? 'ded' : 'pay');
  const step = premium && premium.actual === null && !('hpp' in check.slip) ? 'hpp'
    : answers.bank === 'same' ? 'done'
    : rough && answers.total === null ? 'total'
    : answers.bank === null && !(rough && answers.total === 'diff') ? 'bank'
    : !kind ? 'kind' : answers.total === null ? 'total' : 'lines';
  const ofHalf = LINES.filter(l => l.half === half);
  const shows = (/** @type {CheckLine} */ l) => ['basic', 'tax', 'ni'].includes(l.k) || f.money[l.k] !== 0 || (f.hours[l.k] ?? 0) > 0 || check.extra === l.k || disputes.includes(l.k);
  const rows = ofHalf.filter(shows).map(line => ({ line, money: f.money[line.k], hours: line.k in f.hours ? f.hours[line.k] : null,
    answer: answerFor(line.k, f.money[line.k], check, kept, matched) ?? (disputes.includes(line.k) ? 'diff' : null), now: false }));
  const open = rows.find(r => r.line.k === check.open) ?? rows.find(r => r.answer === null || (r.answer === 'diff' && !check.skip[r.line.k]));
  if (open && step === 'lines') open.now = true;
  /** @type {Record<string, boolean>} */ const only = { other: false, box: hasBox, bh: hasBh, bhOt: hasBh, hpp: !!premium, bp: hasBp };
  const possible = (/** @type {CheckLine} */ l) => only[l.k] ?? true;
  return { step, half, net, total, keptNet: kept.bank, matchedNet: matched.bank ?? null, answers, rows, now: step === 'hpp' ? 'hpp' : open && step === 'lines' ? open.line.k : null,
    absent: ofHalf.filter(l => !shows(l) && possible(l)), disputes, halfway: step === 'bank' && answers.total === 'same' && (rough || disputes.length > 0), rough,
    kinds: LINES.filter(l => l.hours && possible(l)).map(l => l.k) };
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
