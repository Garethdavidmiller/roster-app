// @ts-check
/**
 * paycalc-ytd-source.js — which payslip a Year to Date pair came from, and whether a newer one would help.
 *
 * Owns: which payslips may be named as the source, the one assumed when the member has not said, what re-typing does to
 *   it, what the card says of where the figures stand, and the payslip worth copying them from next.
 * Does NOT own: the card's boxes (paycalc-ytd-card.js), whether a pair FITS its code (paycalc-calc.js → ytdMisfit), or
 *   the periods (paycalc-periods.js). Rules only, but for the one select it fills.
 *
 * Payslips are ISSUED before payday, so from a period's cut-off the member may already hold the payslip "today's"
 * period will pay, and copy its Year to Date totals. Offering only paid payslips would anchor those figures one
 * payslip early, and the cumulative method would count that payslip's pay twice.
 */

import { londonNow } from './date-format.js';
import { readTaxCode, periodInTaxYear, pNumAt, firstPNumOf, lastPNumOf } from './paycalc-calc.js';
import { periodByNum, payslipPeriodNum, visiblePeriods, payslipMayBeInHand, _todayAt, _firstEmployed, _populatePeriodSelect } from './paycalc-periods.js';
import { fdShort } from './paycalc-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

/**
 * May `p` be picked as the source of `ty`'s Year to Date figures? Any of the year's payslips that may be in hand,
 * never one from before the member started: it carries no figures of theirs.
 * @param {{ num: number, cutoff: Date }} p @param {{ first:number, last:number }} ty @param {Date} [now]
 * @param {number} [firstPNum] the member's first payslip
 */
export function ytdSourceOffered(p, ty, now = londonNow(), firstPNum = _firstEmployed()) {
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
export function ytdAutoSource(ty, now = londonNow()) {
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
export function ytdSourceToStamp(raw, hasFigures, ty, now = londonNow(), firstPNum = _firstEmployed()) {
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
export function ytdSourceAfterRetype(raw, { p, ty, now = londonNow(), firstPNum = _firstEmployed() }) {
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
export function ytdAnchorStatus({ p, ty, src, hasFigures, inUse = false, taxCode = '', misfit = false, now = londonNow(), firstPNum = _firstEmployed(), premiumSource = null, hasTaxablePay = false }) {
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

/** Is `p`'s tax only a rough figure (paycalc-check.js rule 2): a code worked out over the year, and no Year to Date figures in use? Never a tax year's
 *  first payslip, which needs none. After payday too, when `ytdUpdateFrom` has stopped asking.
 *  @param {{ p: Period|null|undefined, ty: { first: number }, taxCode: string, inUse: boolean }} a @returns {boolean} */
export function taxIsRough({ p, ty, taxCode, inUse }) {
  return !!p && !inUse && p.num > firstPNumOf(ty) && ytdMovesTax(taxCode);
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
export function ytdUpdateFrom({ p, ty, src, inUse, taxCode, recognised = true, misfit = false, now = londonNow(), firstPNum = _firstEmployed() }) {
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
