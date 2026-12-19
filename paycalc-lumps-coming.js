// @ts-check
/**
 * paycalc-lumps-coming.js — the lumps a payslip's result card says are COMING: the "Coming up" rows in the green-note
 * slot, for the Holiday Pay Premium and Pay Rise Back Pay, and the lump the Year to Date line names on the payslip
 * that carries one (Pay Calculator evolution plan, Release 4; the owner's calls 6 and 7, 19 Dec 2026).
 *
 * WHY IT EXISTS. The green notes that promote both lumps show only on the ONE payslip that carries a lump, and only
 * with a figure on record (paycalc.md invariant 16, `_hppAvailableHere` / `_bpAvailableHere`). So a member with
 * nothing stored, on the payslips before January, was told nothing — and that member is the one who most
 * needs telling (staff-copy.md: "Discovery must not depend on data the member has not supplied yet"). A row here
 * names the lump, the payslip that carries it and what is known of it, and opens its card. It is a teaching surface
 * beside the card headers, never a grouping of the cards (call 9 stays NO).
 *
 * THE RULES, each one a test in paycalc-lumps-coming.test.mjs:
 *  - BEFORE ONLY (owner, 19 Dec 2026: "Before only, clearly marked"). A row shows on the `COMING_BEFORE` payslips
 *    BEFORE the one that carries its lump, and nowhere else: never after it, and never once the carrier's payday has
 *    passed — "once paid, nothing", so an earlier payslip looked back at shows none either. The owner, seeing Release
 *    4's wider windows live, asked "Why is the holiday back pay amount on months it does not apply to?" — a row on a
 *    payslip that does not carry the money read as part of that payslip. One rule for both rows:
 *    carrier − COMING_BEFORE ≤ p ≤ carrier − 1, and the carrier's payday still to come.
 *  - THE ONE EXCEPTION, ON THE CARRIER: the premium with NO known figure. Its green note needs a figure, so without
 *    this the member who most needs the signpost would see nothing on the one payslip that pays it. The row then
 *    reads "On this payslip · not estimated yet" — never a £ on the carrier (the green note is where a figure goes).
 *    Back pay has no such case: its row needs a figure, and a figure on the carrier is its green note's.
 *  - CLEARLY NOT PART OF THIS ESTIMATE. The rows stand under one quiet label, "Coming up — not in this estimate", which
 *    names their group for a screen reader too (`comingRowsHtml`); their £ is in the quiet line's ink, never the
 *    result's figure ink.
 *  - A ROW NEVER SITS BESIDE ITS OWN GREEN NOTE. The note is the fuller surface (the figure and the opt-in tick); it
 *    shows only on the carrier, so the window above already keeps them apart — the check stays, as the belt.
 *  - NEVER A FIGURE THAT IS NOT STORED OR WORKED OUT (invariant 1), AND NEVER A SECOND ONE: the premium's £ is the
 *    card tile's own reading (paycalc-hpp-card.js → hppTileReading), not worked out again here. With no estimate it
 *    reads "not estimated yet", never £0.00; a back-pay lump shows only once the card has a figure (`state` 'computed' or 'manual', £ > 0),
 *    so never for a joiner, a grade with no rate on record ('needs-rate') or a window with nothing in it.
 *  - NEVER "INCLUDES". A row is about money still to come; only the green note's tick puts a lump in the take-home.
 *  - THE PREMIUM ROW is the year the premium card LEADS with (`hppLeadYear`, which already passes over a year the
 *    member cannot see or had no payslip in), checked again here (`visible`, `still`), and only within
 *    the window before its January payslip.
 *  - THE BACK-PAY ROW is the award year's own: in the window before the payslip that pays it, and never on another
 *    year's payslip (a payslip before April), whose card is about another award.
 *
 * The words name both lumps in full ("Holiday Pay Premium", "Pay Rise Back Pay") and every year and payslip by name,
 * never "this year's" (C10). Each lump's estimate keeps its own card's word: the premium's "about", back pay's
 * "roughly".
 *
 * Pure: no DOM, no storage (the premium's figure is read through paycalc-hpp-card.js's pure `hppTileReading`) — the coordinator (paycalc-calculate.js) gathers the facts, paycalc-money-banner.js paints
 * the rows and wires their links. Tested by paycalc-lumps-coming.test.mjs, and through the page by
 * e2e/paycalc-lumps-coming.spec.js.
 */

import { fmt, fdLong } from './paycalc-format.js';
import { pNumAt } from './paycalc-calc.js';
import { hppTileReading } from './paycalc-hpp-card.js';

/** How many payslips BEFORE the one that carries a lump its row shows on (owner, 19 Dec 2026) — never on that
 *  payslip, never after it. */
export const COMING_BEFORE = 2;

/** The words over the rows, which also name their group: what they say is money still to come, outside the figure
 *  above them (owner, 19 Dec 2026: "clearly marked"). */
export const COMING_LABEL = 'Coming up — not in this estimate';

/** Whether the carrier's payday is still to come, by calendar DAY: a payday Date is 12:00 local (paycalc-periods.js),
 *  so a time comparison would keep the row until noon on the day the money lands. From 00:00 local, it is paid.
 *  @param {Payslip} carrier @param {Date} now @returns {boolean} */
const _toCome = (carrier, now) =>
  now < new Date(carrier.payday.getFullYear(), carrier.payday.getMonth(), carrier.payday.getDate());

/** Whether payslip `p` is in the window before the payslip that carries a lump, while that payday is still to come.
 *  @param {Payslip} p @param {Payslip} carrier @param {Date} now @returns {boolean} */
const _justBefore = (p, carrier, now) => _toCome(carrier, now)
  && p.num >= carrier.num - COMING_BEFORE && p.num <= carrier.num - 1;

/** @typedef {{ num: number, payday: Date }} Payslip */
/** @typedef {{ label: string, first: number, last: number }} Year */
/**
 * What the premium row reads: the year the card leads with, the payslip that carries it, and the figure the card's
 * lead block painted (paycalc-hpp.js → hppFigureFor, as calcHPP hands it back), read through the tile's own
 * `hppTileReading` — never worked out again here, so the row's £ is the tile's.
 * @typedef {{ ty: Year, carrier: Payslip|null, visible: boolean, still: 'none'|'done'|'open',
 *   figure: import('./paycalc-hpp.js').HppFigure | null }} PremiumFacts
 */
/**
 * What the back-pay row reads: the card's state (paycalc-backpay.js → bpState), the award year on screen and the
 * payslip that pays it.
 * @typedef {{ state: string, amount: number, pNum: number, fromPayslip: boolean, awardTy: Year,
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
  const tile = hpp.figure ? hppTileReading(hpp.figure, true) : null;          // the lead block's tile, as painted
  if (tile && !tile.ok) return null;                                           // which figure wins is not known
  const title = `Holiday Pay Premium for ${hpp.ty.label}`;
  // The carrier itself, only with no known figure and its payday still to come: the signpost, never a £.
  if (p.num === hpp.carrier.num && _toCome(hpp.carrier, now) && !tile?.known) {
    return { kind: 'hpp', icon: '🏖️', title, line: 'On this payslip · not estimated yet' };
  }
  if (!_justBefore(p, hpp.carrier, now)) return null;
  return { kind: 'hpp', icon: '🏖️', title, line: `${_where(hpp.carrier)} · ${_premiumFigure(tile)}` };
}

/** The premium's figure in words — the £ the card's tile headlines, with the words the card puts beside it; never
 *  £0.00 for "nothing to go on". @param {import('./paycalc-hpp-card.js').HppTileReading|null} f @returns {string} */
function _premiumFigure(f) {
  if (!f || !f.known) return 'not estimated yet';
  if (f.source === 'confirmed') return `${fmt(f.amount)}, confirmed`;
  if (f.source === 'exact') return `${fmt(f.amount)}, your figure`;
  // The tile's partial figure, said as partial (its label's words); the card names the complete one beside it.
  if (f.incomplete) return `${fmt(f.amount)} from the payslips that could be read`;
  // The saved choice could not be read: the tile shows the payslips' figure, and the card says which is in use.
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
    line: `${_where(bp.paidIn)} · ${bp.fromPayslip ? `${fmt(bp.amount)}, from your payslip` : `roughly ${fmt(bp.amount)}`}` };
}

/** Which payslip carries the lump — always a later one than the payslip on screen, its payday still to come.
 *  @param {Payslip} carrier */
const _where = (carrier) => `On your ${fdLong(carrier.payday)} payslip`;

/**
 * The rows' markup: a group named by its label, "Coming up — not in this estimate" (`COMING_LABEL`), the label first,
 * then each row a `.sum-row` button with a trailing ›, `data-card` naming the card it opens. Every word is
 * app-internal (fixed text, a year label, `fmt`'s £ and `fdLong`'s date), so nothing needs escaping.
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
 * The Year to Date line's opening on a payslip that carries a lump (call 7, owner, 19 Dec 2026): it names the lump
 * and says why the figures matter most here. WHEN the line shows is unchanged (paycalc-periods.js → ytdUpdateFrom);
 * this only says more where it shows. '' on any other payslip, where the line reads as it always has.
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
