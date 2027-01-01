// @ts-check
/**
 * paycalc-lumps-coming.js — the lumps a payslip's result card says are COMING: the "Coming up" rows in the green-note
 * slot, for the Holiday Pay Premium and Pay Rise Back Pay, and the lump the Year to Date line names on the payslip that
 * carries one (owner decision).
 *
 * WHY IT EXISTS. The green notes show only on the ONE payslip that carries a lump, and only with a figure on record
 * (invariant 16), so the member with nothing stored, who most needs telling, would be told nothing (staff-copy.md:
 * "Discovery must not depend on data the member has not supplied yet"). A teaching surface beside the card headers,
 * never a grouping of the cards (owner decision).
 *
 * THE RULES:
 *  - BEFORE ONLY (owner decision: "Before only, clearly marked"). A row shows on the `COMING_BEFORE` payslips BEFORE
 *    the one that carries its lump, while that payday is still to come, and nowhere else: on any other payslip it reads
 *    as part of a payslip that does not carry the money.
 *  - THE ONE EXCEPTION, ON THE CARRIER: the premium with NO known figure, whose green note cannot show. The row reads
 *    "On this payslip · not estimated yet", never a £. Back pay has no such case: its row needs a figure.
 *  - CLEARLY NOT PART OF THIS ESTIMATE: under one quiet label (`COMING_LABEL`), their £ never in the result's figure
 *    ink.
 *  - NEVER BESIDE ITS OWN GREEN NOTE. The window already keeps them apart; the check is the belt.
 *  - NEVER A FIGURE THAT IS NOT STORED OR WORKED OUT (invariant 1), AND NEVER A SECOND ONE: the premium's £ is the card
 *    tile's own reading (hppTileReading). With no estimate it reads "not estimated yet", never £0.00; back pay shows
 *    only in `state` 'computed' or 'manual' with £ > 0, so never for a joiner or a grade with no rate on record.
 *  - NEVER "INCLUDES": only the green note's tick puts a lump in the take-home.
 *  - THE PREMIUM ROW is the year the card LEADS with (`hppLeadYear`), checked again here (`visible`, `still`).
 *  - THE BACK-PAY ROW is the award year's own, never on another year's payslip, whose card is about another award.
 *
 * Every lump, year and payslip is named in full, never "this year's" (C10). Each estimate keeps its own card's word:
 * the premium's "about", back pay's "roughly".
 *
 * Pure: no DOM, no storage. paycalc-price-and-paint.js gathers the facts; paycalc-money-banner.js paints the rows.
 * Tests: paycalc-lumps-coming.test.mjs, e2e/paycalc-lumps-coming.spec.js.
 */

import { fmt, fdLong } from './paycalc-format.js';
import { pNumAt } from './paycalc-calc.js';
import { hppTileReading } from './paycalc-hpp-view.js';

/** How many payslips BEFORE the one that carries a lump its row shows on (owner): never on it, never after it. */
export const COMING_BEFORE = 2;

/** The words over the rows, which also name their group (owner decision: "clearly marked"). */
export const COMING_LABEL = 'Coming up — not in this estimate';

/** Whether the carrier is still to be paid, on the app's one clock: a payday counts as paid from 12:00 (owner;
 *  DECISIONS.md), which is the hour a payday Date carries. On payday morning the premium card still says "next", and so
 *  does the row. @param {Payslip} carrier @param {Date} now @returns {boolean} */
const _toCome = (carrier, now) => now < carrier.payday;

/** Whether `p` is in the window before the payslip that carries a lump, while that payday is still to come.
 *  @param {Payslip} p @param {Payslip} carrier @param {Date} now @returns {boolean} */
const _justBefore = (p, carrier, now) => _toCome(carrier, now)
  && p.num >= carrier.num - COMING_BEFORE && p.num <= carrier.num - 1;

/** @typedef {{ num: number, payday: Date }} Payslip */
/** @typedef {{ label: string, first: number, last: number }} Year */
/**
 * What the premium row reads: the year the card leads with, the payslip that carries it, and the figure the lead block
 * painted, never worked out again here.
 * @typedef {{ ty: Year, carrier: Payslip|null, visible: boolean, still: 'none'|'open',
 *   figure: import('./paycalc-hpp.js').HppFigure | null }} PremiumFacts
 */
/**
 * What the back-pay row reads: the card's state, the award year on screen and the payslip that pays it.
 * @typedef {{ state: string, amount: number, pNum: number, isEstimate?: boolean, fromPayslip: boolean, awardTy: Year,
 *   paidIn: Payslip|null }} BackPayFacts
 */
/** One row: which card it opens, its icon, its title and its line. @typedef {{ kind: 'hpp'|'bp', icon: string,
 *  title: string, line: string }} ComingRow */

/**
 * The "Coming up" rows for the payslip on screen: at most two, the premium's first.
 * @param {{ p: Payslip, now: Date, hpp: PremiumFacts|null, bp: BackPayFacts|null,
 *           greenNote: { hpp: boolean, bp: boolean } }} f  `greenNote` — each lump's green note is showing
 * @returns {ComingRow[]}
 */
export function lumpsComing({ p, now, hpp, bp, greenNote }) {
  return [_premiumRow(p, now, hpp, greenNote.hpp), _backPayRow(p, now, bp, greenNote.bp)]
    .filter(/** @returns {r is ComingRow} */ r => r !== null);
}

/** @param {Payslip} p @param {Date} now @param {PremiumFacts|null} hpp @param {boolean} noteShown @returns {ComingRow|null} */
function _premiumRow(p, now, hpp, noteShown) {
  if (!hpp || noteShown) return null;
  if (!hpp.visible || hpp.still === 'none') return null;                       // a joiner's year, or one they cannot see
  if (!hpp.carrier) return null;
  const tile = hpp.figure ? hppTileReading(hpp.figure, true) : null;
  if (tile && !tile.ok) return null;                                           // which figure wins is not known
  const title = `Holiday Pay Premium for ${hpp.ty.label}`;
  // The carrier itself, only with no known figure: the signpost, never a £.
  if (p.num === hpp.carrier.num && _toCome(hpp.carrier, now) && !tile?.known) {
    return { kind: 'hpp', icon: '🏖️', title, line: 'On this payslip · not estimated yet' };
  }
  if (!_justBefore(p, hpp.carrier, now)) return null;
  return { kind: 'hpp', icon: '🏖️', title, line: `${_where(hpp.carrier)} · ${_premiumFigure(tile)}` };
}

/** The premium's figure in words: the £ the card's tile headlines, never £0.00 for "nothing to go on".
 *  @param {import('./paycalc-hpp-view.js').HppTileReading|null} f @returns {string} */
function _premiumFigure(f) {
  if (!f || !f.known) return 'not estimated yet';
  if (f.source === 'confirmed') return `${fmt(f.amount)}, confirmed`;
  if (f.source === 'exact') return `${fmt(f.amount)}, your figure`;
  // Said as partial; the card names the complete one beside it.
  if (f.incomplete) return `${fmt(f.amount)} from the payslips that could be read`;
  // The saved choice could not be read: the card says which figure is in use.
  if (f.damaged) return `about ${fmt(f.amount)} — choose its source in the card`;
  return `about ${fmt(f.amount)}`;
}

/** @param {Payslip} p @param {Date} now @param {BackPayFacts|null} bp @param {boolean} noteShown @returns {ComingRow|null} */
function _backPayRow(p, now, bp, noteShown) {
  if (!bp || noteShown) return null;
  if (bp.state !== 'computed' && bp.state !== 'manual') return null;           // no figure: nothing is announced
  if (!(bp.amount > 0) || !bp.paidIn || bp.paidIn.num !== bp.pNum) return null;
  const first = pNumAt(bp.awardTy.first), last = pNumAt(bp.awardTy.last);
  if (bp.pNum < first || bp.pNum > last) return null;                          // the lump is the award year's own
  if (p.num < first || !_justBefore(p, bp.paidIn, now)) return null;               // before April is another award's
  return { kind: 'bp', icon: '📈', title: `Pay Rise Back Pay for ${bp.awardTy.label}`,
    line: `${bp.isEstimate ? `Could land on your ${fdLong(bp.paidIn.payday)} payslip` : _where(bp.paidIn)} · ${bp.fromPayslip ? `${fmt(bp.amount)}, from your payslip` : `roughly ${fmt(bp.amount)}`}` };
}

/** Which payslip carries the lump. @param {Payslip} carrier */
const _where = (carrier) => `On your ${fdLong(carrier.payday)} payslip`;

/**
 * The rows' markup: a group named by its label, then each row a `.sum-row` button, `data-card` naming the card it
 * opens. Every word is app-internal (fixed text, a year label, `fmt`'s £ and `fdLong`'s date), so nothing needs
 * escaping.
 * @param {ComingRow[]} rows @returns {string} HTML ('' for none, which the slot's `:empty` hides)
 */
export function comingRowsHtml(rows) {
  if (!rows.length) return '';
  return `<div class="coming-group" role="group" aria-labelledby="lumpsComingLabel">`
    + `<p class="coming-label" id="lumpsComingLabel">${COMING_LABEL}</p>`
    + rows.map(r => `<button type="button" class="sum-row coming-row" data-card="${r.kind}">`
    + `<span class="coming-ico" aria-hidden="true">${r.icon}</span>`
    + `<span class="lbl"><span class="coming-title">${r.title}</span><span class="coming-line">${r.line}</span></span>`
    + '<span class="coming-go" aria-hidden="true">›</span></button>').join('')
    + '</div>';
}

/**
 * The Year to Date line's opening on a payslip that carries a lump (owner decision): it names the lump and says why the
 * figures matter most here. WHEN the line shows is paycalc-ytd-source.js → ytdUpdateFrom's. '' on any other payslip.
 * @param {{ hpp: boolean, bp: boolean }} here  each lump's green note is showing on this payslip
 * @returns {string} plain text, ending in a space when not empty
 */
export function ytdNudgeLump({ hpp, bp }) {
  if (!hpp && !bp) return '';
  const what = hpp && bp ? 'your Holiday Pay Premium and your Pay Rise Back Pay'
    : hpp ? 'your Holiday Pay Premium' : 'your Pay Rise Back Pay';
  return hpp && bp
    ? `This payslip carries ${what}. They are taxed as pay on this one payslip, so their tax depends on your pay for the year so far. `
    : `This payslip carries ${what}. It is taxed as pay on this one payslip, so its tax depends on your pay for the year so far. `;
}
