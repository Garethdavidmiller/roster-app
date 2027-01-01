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
 *    calls that figure theirs. An amount typed off the payslip goes in the five fields it always had (`KEPT_FIELD`), where old
 *    "Same"s are too, so one found there is never called theirs either. WHAT IS TO BE ASKED ABOUT is kept in `ASK_FIELD` (`askText`): the
 *    hours the payslip shows, its rate, and which line the money in "Any other payslip adjustment" is for. That box already saves the £, so
 *    no figure is kept that the payslip's own entries did not have. The hours lines' other answers last until the page is left.
 * 5. IT COULD BE EITHER, AND THE MEMBER SAYS WHICH (owner): a shift missed or wrong in the calendar or on this page, or a mistake
 *    on the payslip. The payslip's hours change this page; the member's own are kept, the figures worked out on the payslip's
 *    (`slip`), and they are helped to ask. Never a nudge to delete hours somebody worked.
 * 6. ONLY LINES SEEN ON A PAYSLIP ARE NAMED (paycalc.md → Payslip line names); anything else is "a line that isn't here". There are two
 *    kinds of payslip, so once the bank differs it asks which, and says that one's names (paycalc-check-names.js).
 * 7. A DIFFERENCE IS INFORMATION: nothing is red (owner).
 * 8. A MATCH IS NOT AN ALL-CLEAR: a shift missing from both agrees with itself. Every good end lists what was counted and asks what is not.
 * 9. IT REMEMBERS: what an earlier payslip was short of is asked about on this one, before its own lines (paycalc-check-owed.js).
 */

import { HM_PAIRS } from './paycalc-format.js';
import { shownPennies as pennies } from './paycalc-calc.js';
import { owedView, dropLate, lateBy, toAsk } from './paycalc-check-owed.js';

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
/** The lines whose £ can be taken as the payslip's ("Use £…"): they have no box of their own, so the difference is carried in "Any other payslip adjustment". */
const MOVABLE = Object.freeze(['basic', 'london']);
/** What is to be asked about, as it is saved: which of the two payslips it is, then the minutes the payslip shows for each line the member keeps their
 *  own of ("hours rdw:0 ot:300"; `hpp:0`, no premium on it), the rate it was paid at where that is not theirs ("rate:21486", paycalc-check-rate.js), then what it has of an EARLIER payslip's (`late`: paycalc-check-owed.js rule 3),
 *  then the PENCE the payslip pays differently on a line taken as its own, with what the adjustment box held then ("basic:-24636 other:-24636": `moved`, `carried`). '' for nothing to
 *  keep. @param {Record<string, number>} slip @param {string} kind @param {Record<string, number>} [late] @param {number} [rate] what it paid an hour, 0 for theirs
 *  @param {Record<string, number>} [moved] pounds, by line @param {number} [carried] pounds */
export const askText = (slip, kind, late = {}, rate = 0, moved = {}, carried = 0) => {
  const pence = Object.entries(moved).map(([k, by]) => /** @type {const} */ ([k, Math.round(by * 100)])).filter(([, by]) => by !== 0);
  const lines = Object.entries({ ...slip, ...(rate ? { rate: Math.round(rate * 1000) } : {}), ...late, ...(pence.length ? { ...Object.fromEntries(pence), other: Math.round(carried * 100) || 0 } : {}) }).map(([k, n]) => `${k}:${n}`);
  return lines.length ? [kind, ...lines].filter(Boolean).join(' ') : '';
};
/** …and read back: only a line this page has, with minutes that are a number. A MINUS IS READ: unread, hours added to a line whose hours were being taken back
 *  (`add-missing`) were kept and then forgotten, and the next payslip never asked about them. A LINE TAKEN AS THE PAYSLIP'S is read only with what the adjustment box
 *  held: without it nothing can say the box still carries that money (`dropStale`). @param {unknown} text
 *  @returns {{ slip: Record<string, number>, kind: import('./paycalc-check-names.js').PayslipKind, late: Record<string, number>, rate: number, moved: Record<string, number>, carried: number }} */
export function readAsk(text) {
  const words = typeof text === 'string' ? text.split(' ') : [];
  /** @type {Record<string, number>} */ const slip = {};
  /** @type {Record<string, number>} */ const late = {};
  /** @type {Record<string, number>} */ const moved = {};
  let rate = 0, /** @type {number|null} */ carried = null;
  for (const w of words) {
    const [, day = '', k = '', n = ''] = /^(\d{4}-\d\d-\d\d\/)?([a-zA-Z]+):(-?\d{1,7})$/.exec(w) ?? [];
    if (k === 'rate' && !day && Number(n) > 0) rate = Number(n) / 1000;
    if (k === 'other' && !day) carried = Number(n) / 100;
    if (MOVABLE.includes(k) && !day && Number(n)) moved[k] = Number(n) / 100;
    if (k !== 'hpp' && !HM_PAIRS.some(p => p.cat === k)) continue;
    if (day) late[day + k] = Number(n); else if (/^-?\d{1,5}$/.test(n)) slip[k] = Number(n);   // below nothing: hours taken back, and fewer of its own
  }
  return { slip, kind: words[0] === 'hours' || words[0] === 'plain' ? words[0] : '', late, rate, moved: carried === null ? {} : moved, carried: carried ?? 0 };
}
/** How far a kept figure may sit and still be "the same", in £: payroll's own rounding on the tax, and so the bank; to the penny on
 *  the pension, a setting to be proved right (owner). */
const ROOM = Object.freeze({ bank: 2, tax: 2, pension: 0.005 });
/** What a payslip's own rounding comes to: it rounds each week's line, this page each total. */
export const PENCE = 0.05;
/** The lines taken as the payslip's that are STILL MORE THAN PENCE from this page's own, in the payslip's order. Nobody has said which of the two is right, so each
 *  is one to ask about (owner, 29 Dec 2026): it ended on a tick, "Your payslip matches", over a line £246 apart. Pence are rounding, and nothing to ask.
 *  @param {Record<string, number>} moved @returns {{ k: string, by: number }[]} by — £ the payslip pays more (less, below nothing) than this page works out */
export const movedOut = moved => LINES.filter(l => Math.abs(moved[l.k] ?? 0) > PENCE + 1e-9).map(l => ({ k: l.k, by: moved[l.k] }));
/** The room one question has. @param {string} k */
const roomOf = k => /** @type {Record<string, number>} */ (ROOM)[k] ?? PENCE;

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
 *    `rate`: £ an hour the payslip paid, where the member says theirs is another (paycalc-check-rate.js); 0, this page's.
 *  - `moved`: £ the payslip pays differently on a line with no box of its own, carried in "Any other payslip adjustment",
 *    which holds `carried` while it is so. KEPT WITH THE PAYSLIP (`askText`): a line still more than pence out is one to ask about
 *    (`movedOut`), and forgotten on a reload, or at Start again, it went back to a tick. `asleep`: those two WHILE THE BOX HOLDS SOMETHING ELSE: counted nowhere,
 *    and kept all the same, so the box put back is the line taken again (`dropStale`). Money in that box that no line is known to be
 *    (put there by hand) is asked about before more is moved, or the same difference is taken twice; `apart`: the lines it was said not to be for.
 *  - `open`: the line opened by hand. `extra`: a line the payslip has and the estimate does not. `codeOk`: the tax code the
 *    member says is right. `missing`: '' while they pick what neither has (rule 8), then its category. `draft`: what is half typed in its box; `left`: that box has been left.
 *  - `changes`: what this check has changed on the page, one a thing, with what it was before the first (`from`; `cat` and `mins`: an Hours row, and what it is now). `note` says the last one over the question it asks again, at the
 *    take-home it was said of (`at`); `undo` puts it back. `wrote`: every box they put something in, and what: one that holds something
 *    else since was changed by hand. `first`: that question has not been asked yet, so it is asked in full.
 *  - `late`: what this payslip has of an earlier one's (paycalc-check-owed.js rule 3). `look`: neither of the two figures was theirs, so each line is looked for; `refused`: those two.
 * @typedef {{ late: Record<string, number>, rate: number, look: boolean, refused: number[], said: Record<string, { said: 'same'|'diff', fig: number }>, skip: Record<string, boolean>, slip: Record<string, number>,
 *   moved: Record<string, number>, carried: number, asleep: { moved: Record<string, number>, carried: number }|null, apart: Record<string, boolean>, open: string|null, extra: string|null, missing: string|null, draft: string, left: boolean, codeOk: string,
 *   changes: { name: string, from: string|number|boolean, now: string, cat?: string, mins?: number }[], wrote: Record<string, string|number|boolean>, note: string, first: boolean, at: number, undo: ((() => boolean) & { stands: () => boolean })|null }} Check
 *   `undo` — says whether it put everything back; `stands`: it still can (another payslip it would rewrite is as the change left it)
 */
/** @returns {Check} */
export const newCheck = () => ({ late: {}, rate: 0, look: false, refused: [], said: {}, skip: {}, slip: {}, moved: {}, carried: 0, asleep: null, apart: {}, open: null, extra: null, missing: null, draft: '', left: false, codeOk: '',
  changes: [], wrote: {}, note: '', first: false, at: 0, undo: null });
/** What belongs to the question on screen, and is gone with it: an Undo never brings these back. */
const IN_HAND = Object.freeze(['open', 'extra', 'missing', 'draft', 'left', 'note', 'first', 'undo']);
/** Every answer as it stands, for an Undo to put back. ALL BUT `IN_HAND`, never a list of what to keep: a new field left off that list was one Undo lost without a word. @param {Check} check */
export const answersNow = check => /** @type {Omit<Check, 'open'|'extra'|'missing'|'draft'|'left'|'note'|'first'|'undo'>} */ (structuredClone(Object.fromEntries(Object.entries(check).filter(([k]) => !IN_HAND.includes(k)))));
/** What the last change said, and its Undo, which never stands without it. @param {Check} check */
export const clearNote = check => Object.assign(check, { note: '', undo: null });
/** A payslip's check as it was left, from what is kept: the lines to be asked about are asked no more. @param {Record<string, number>} slip @param {Record<string, number>} [late] @param {number} [rate]
 *  @param {Record<string, number>} [moved] @param {number} [carried] @returns {Check} */
export const checkFrom = (slip, late = {}, rate = 0, moved = {}, carried = 0) => ({ ...newCheck(), slip, late, rate, moved, carried, skip: Object.fromEntries(Object.keys(slip).map(k => [k, true])) });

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
  const room = roomOf(k), out = Math.abs(held - Math.abs(fig)) - 1e-9;
  return out <= room ? 'same' : theirs == null && out <= 2 * room ? null : 'diff';
}

/** A line's hours, in minutes. @param {CheckFigures} f @param {string} cat */
export const minsOn = (f, cat) => Math.round((f.hours[cat] ?? 0) * 60);

/**
 * Drop what no longer holds because the member changed the page by hand: a dispute the page now agrees with, and words about a
 * take-home that has moved on: a change put back by hand was not "the difference", and saying so sent the member to alter their calendar.
 * MONEY THE ADJUSTMENT BOX NO LONGER CARRIES IS PUT TO SLEEP, NEVER DROPPED (`asleep`): the line shows this page's own figure and is asked afresh while the box
 * holds something else, and is the payslip's again once it holds what it held. Dropped, a ± pressed twice, or a digit deleted and typed back, left the box exactly as
 * "Use £…" had with nothing to ask about, and the tick came back over the same difference (paycalc-check-saved.js judges a saved payslip by the same rule). A BOX CHANGED SINCE, at the same take-home (1190L to 1190T), is
 * by hand too: Undo would take what they typed away. It goes WITH NOTHING SAID LEFT TO DROP as well: a box in `wrote` that outlived its note made the next
 * change look changed by hand, and its note and Undo went as they were written (a tax code changed in Your Settings, and nothing on screen said so).
 * A TAKE-HOME STILL WAITING FOR THE CALENDAR is not one that has moved on: a payslip come back to is priced once without its gold hours, a moment before they land.
 * @param {Check} check @param {{ priced: (slip: Record<string, number>, late: Record<string, number>) => CheckFigures, owed?: readonly import('./paycalc-check-owed.js').Owed[]|null, premiumKnown?: boolean, byHand?: boolean, settling?: boolean }} now
 *   `priced`: this payslip on these hours; `owed`: what earlier ones still are, null where that cannot be read; `premiumKnown`: the premium this one paid is on record; `byHand`: a box in `wrote` holds something else, or what Undo would put back has changed;
 *   `settling`: the calendar's days are still being read
 */
export function dropStale(check, { priced, owed = null, premiumKnown = false, byHand = false, settling = false }) {
  dropLate(check.late, owed);
  const late = lateBy(check.late), mine = priced({}, late), { net } = priced(check.slip, late).money;
  for (const [cat, mins] of Object.entries(check.slip)) if (cat === 'hpp' ? premiumKnown : minsOn(mine, cat) === mins) delete check.slip[cat];
  const holds = (/** @type {number} */ carried) => Math.abs(mine.money.other - carried) < 0.005;
  if (check.asleep && holds(check.asleep.carried)) Object.assign(check, check.asleep, { asleep: null });
  else if (Object.keys(check.moved).length && !holds(check.carried)) Object.assign(check, { asleep: { moved: check.moved, carried: check.carried }, moved: {} });
  if (byHand || ((check.note || check.changes.length) && !settling && Math.abs(net - check.at) >= 0.005)) Object.assign(clearNote(check), { changes: [], wrote: {} });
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
 * @typedef {{ step: 'hpp'|'owed'|'bank'|'kind'|'total'|'lines'|'done', half: Half, net: number, total: number, keptNet: number|null, matchedNet: number|null,
 *   answers: { bank: 'same'|'diff'|null, total: 'same'|'diff'|null }, rows: CheckRow[], now: string|null, absent: CheckLine[],
 *   disputes: string[], out: ReturnType<typeof movedOut>, settled: string[], owed: import('./paycalc-check-owed.js').OwedView, halfway: boolean, rough: boolean, kinds: string[] }} CheckView
 *   `rows` — the half being walked, each with a figure; `now` — the line asked about, null when none is left; `absent` — lines this
 *   payslip could carry that the estimate has none of; `disputes` — the lines kept against the payslip (`rate`: every hour's), but for those a later one has put right (`settled`); `out` — the lines taken as the payslip's and still more than pence out (`movedOut`); `halfway` — the pay before tax is the same and
 *   the bank still to ask, or not asked since the page was opened, which is an end for anyone who stops there; `rough` — the tax is; `kinds` — the hours lines this payslip could have;
 *   `keptNet`, `matchedNet` — the take-home on record: what was typed, else what it matched at (rule 4)
 */

/** Which question comes next (rules 2, 9). @param {{ premiumAsked: boolean, answers: CheckView['answers'], rough: boolean, kind: string, settled: boolean, owed: boolean }} a
 *  settled — all there was to ask about has been put right since; owed — an earlier payslip's hours are still to be asked about @returns {CheckView['step']} */
function stepOf({ premiumAsked, answers, rough, kind, settled, owed }) {
  if (premiumAsked) return 'hpp';
  if (answers.bank === 'same' || settled) return 'done';
  if (owed && answers.total !== 'same') return 'owed';
  if (rough && answers.total === null) return 'total';
  if (answers.bank === null && !(rough && answers.total === 'diff')) return 'bank';
  return !kind ? 'kind' : answers.total === null ? 'total' : 'lines';
}

/**
 * Where the check stands: a function of the figures and the answers alone, so the page can be drawn again at any time.
 * @param {{ figures: CheckFigures, check: Check, kept: Record<string, number|null>, matched?: Record<string, number>, hasBh: boolean, hasBox: boolean, premium: CheckPremium, hasBp: boolean, rough: boolean,
 *   kind: import('./paycalc-check-names.js').PayslipKind, all?: CheckFigures, owed?: readonly import('./paycalc-check-owed.js').Owed[]|null, settled?: string[] }} a
 *   premium, hasBp — null, or false, on any payslip but the one that carries it: their cards fill in that payslip's alone
 *   rough — no Year to Date figures behind the tax (rule 2)
 *   figures — on the payslip's own hours where the two disagree (`slip`), before `moved`; all — the same with everything undecided of an earlier payslip's on it; owed, settled — paycalc-check-owed.js
 * @typedef {{ estimate: number, actual: number|null }|null} CheckPremium  this page's estimate of it, 0 for none, and what the payslip paid once that is on record
 * @returns {CheckView}
 */
export function checkView({ figures, all = figures, owed: owes = null, settled: right = [], check, kept, matched = {}, hasBh, hasBox, premium, hasBp, rough, kind }) {
  const f = asShown(figures, check.moved);
  const { net, total } = f.money;
  const answers = { bank: answerFor('bank', net, check, kept, matched), total: answerFor('total', total, check, kept, matched) };
  const against = [...(check.rate ? ['rate'] : []), ...toAsk(check.slip, () => -1, !!premium?.estimate)];   // hours that agree now have left `slip` already (dropStale)
  const settled = against.filter(k => right.includes(k)), disputes = against.filter(k => !right.includes(k)), out = movedOut(check.moved);
  const owed = owedView({ owed: owes, late: check.late, look: check.look, asked: answers, rough, none: f, all, room: roomOf(rough ? 'total' : 'bank') });
  const half = /** @type {Half} */ (answers.total === 'same' ? 'ded' : 'pay');
  const step = stepOf({ premiumAsked: !!premium && premium.actual === null && !('hpp' in check.slip), answers, rough, kind, settled: settled.length > 0 && !disputes.length, owed: owed.undecided.length > 0 });
  const ofHalf = LINES.filter(l => l.half === half);
  const shows = (/** @type {CheckLine} */ l) => ['basic', 'tax', 'ni'].includes(l.k) || f.money[l.k] !== 0 || (f.hours[l.k] ?? 0) > 0 || check.extra === l.k || (check.said[l.k]?.said === 'diff' && check.said[l.k].fig === 0) || against.includes(l.k);
  const rows = ofHalf.filter(shows).map(line => ({ line, money: f.money[line.k], hours: line.k in f.hours ? f.hours[line.k] : null,
    answer: answerFor(line.k, f.money[line.k], check, kept, matched) ?? (against.includes(line.k) ? 'diff' : null), now: false }));
  const open = rows.find(r => r.line.k === check.open) ?? rows.find(r => r.answer === null || (r.answer === 'diff' && !check.skip[r.line.k]));
  if (open && step === 'lines') open.now = true;
  /** @type {Record<string, boolean>} */ const only = { other: false, box: hasBox, bh: hasBh, bhOt: hasBh, hpp: !!premium, bp: hasBp };
  const possible = (/** @type {CheckLine} */ l) => only[l.k] ?? true;
  return { step, half, net, total, keptNet: kept.bank, matchedNet: matched.bank ?? null, answers, rows, now: step === 'hpp' || (step === 'owed' && owed.look?.cat === 'hpp') ? 'hpp' : open && step === 'lines' ? open.line.k : null,
    absent: ofHalf.filter(l => !shows(l) && possible(l)), disputes, out, settled, owed, halfway: step === 'bank' && answers.total === 'same' && (rough || !check.said.bank || disputes.length + out.length + owed.owing.length > 0), rough,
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

/** An hours row's reader with the payslip's own figures in place of this page's, for the lines the member keeps (rule 5), and an earlier payslip's hours on top of the
 *  rest (rule 9). @param {(cat: string) => number} own this page's hours, by category @param {Record<string, number>} slip minutes by category @param {Record<string, number>} [late] the same */
export const hoursAsSlip = (own, slip, late = {}) => (/** @type {string} */ hId) => {
  const cat = HM_PAIRS.find(p => p.hId === hId)?.cat ?? '';
  return cat in slip ? slip[cat] / 60 : own(cat) + (late[cat] ?? 0) / 60;
};
