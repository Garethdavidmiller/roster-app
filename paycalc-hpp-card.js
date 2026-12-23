// @ts-check
/**
 * paycalc-hpp-card.js — what the Holiday Pay Premium card SHOWS for a tax year: part 1 (which premium comes
 *   next, and when), part 2 (how much, and from what), part 3 (where the figure comes from, and the one act that
 *   makes it closer), and the "one after" disclosure.
 *
 * Owns: the two blocks' element ids (HPP_BLOCKS), their painting (renderHppLead, renderHppNext), the card's
 *   year chip and its "How is this calculated?" note, and the fill's receipt on this card (setHppFillReceipt).
 * Does NOT own: any figure — each block paints the `HppFigure` that paycalc-hpp.js → hppFigureFor worked out and
 *   that calcHPP hands in — nor any write (the one writer is keepYearFigure; the rough source's box writes the year's
 *   Year to Date pair through paycalc-ytd-in-place.js), nor part 4, the payslip's own
 *   figure beside the estimate (paycalc-hpp-confirm.js), nor the fill itself (paycalc-year-card.js →
 *   runFillForYear, wired by paycalc-card-inputs.js).
 *
 * ONE YEAR PER BLOCK. The lead block keeps the card's original ids (every spec and the notice name them); the
 * block for the year after has its own (`hppNext…`), so its radios and typed box can only ever act on its year.
 * NAMED YEARS EVERYWHERE (C10): nothing here says "this year's" or "last year" — a 2026/27 payslip's card
 * leads with 2025/26, so a relative word would point at the wrong year.
 * Reads nothing and writes nothing of its own but the DOM. A stand-in element with no attributes (a unit test's)
 * is left alone by the `data-row` marks.
 */

import { HPP_PERCENT } from './paycalc-calc.js';
import { getPeriods, payslipMayBeInHand } from './paycalc-periods.js';
import { fmt, fdList, fdLong } from './paycalc-format.js';
import { formatISO } from './date-format.js';
import { moneyTextComplete } from './number-utils.js';
import { skippedAdvice } from './paycalc-unread.js';
import { hppPayslipForTaxYear, periodsInTaxYear } from './paycalc-hpp-schedule.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./paycalc-hpp.js').HppFigure} HppFigure */
/** @typedef {'lead'|'next'} HppBlock */
/** @typedef {{ viewedTy: TaxYear|null, viewedP: Period|undefined, hold: boolean }} HppCtx */

/**
 * Put a premium read off a payslip back in its box: this card's two boxes for one.
 * Never over the member's own text while it is not a figure: it stays, with its reason under it, until they mend it —
 * but only on the payslip it was typed for. Carried to another one, a "." hid that payslip's confirmed premium,
 * and clearing it then deleted that premium (`data-for` names whose text the box holds).
 * @param {HTMLInputElement} input @param {string|null} raw the figure as stored @param {string} on the payslip, in words
 */
export function showTypedFigure(input, raw, on) {
  if (document.activeElement !== input && (input.dataset.for !== on || moneyTextComplete(input.value))) input.value = raw || '';
  input.dataset.for = on;
}

/** Each block's element ids. The lead block's are the card's original ones. */
export const HPP_BLOCKS = /** @type {const} */ ({
  lead: { radioName: 'hppMode', hours: 'hppModeHours', ytd: 'hppModeYtd', exact: 'hppModeExact',
    hoursAmt: 'hppModeHoursAmt', ytdAmt: 'hppModeYtdAmt', exactAmt: 'hppModeExactAmt', modeName: 'hppModeName',
    tile: 'hppTile', label: 'hppLabel', amount: 'hppAmount', basis: 'hppBasis',
    hoursWrap: 'hppHoursWrap', fillBtn: 'hppFillBtn', fillLabel: 'hppFillLabel', receipt: 'hppFillReceipt',
    ytdWrap: 'hppYtdWrap', ytdNeeds: 'hppYtdNeeds', exactWrap: 'hppExactWrap', exactInput: 'hppExactAmt',
    exactLabel: 'hppExactLabel', exactHint: 'hppExactHint',
    ytdField: 'hppYtdField', ytdInput: 'hppYtdPayIn', ytdLabel: 'hppYtdPayLabel', ytdWarn: 'hppYtdPayWarn' },
  next: { radioName: 'hppNextMode', hours: 'hppNextModeHours', ytd: 'hppNextModeYtd', exact: 'hppNextModeExact',
    hoursAmt: 'hppNextModeHoursAmt', ytdAmt: 'hppNextModeYtdAmt', exactAmt: 'hppNextModeExactAmt', modeName: 'hppNextModeName',
    tile: 'hppNextTile', label: 'hppNextLabel', amount: 'hppNextAmount', basis: 'hppNextBasis',
    hoursWrap: 'hppNextHoursWrap', fillBtn: 'hppNextFillBtn', fillLabel: 'hppNextFillLabel', receipt: 'hppNextFillReceipt',
    ytdWrap: 'hppNextYtdWrap', ytdNeeds: 'hppNextYtdNeeds', exactWrap: 'hppNextExactWrap', exactInput: 'hppNextExactAmt',
    exactLabel: 'hppNextExactLabel', exactHint: 'hppNextExactHint',
    ytdField: 'hppNextYtdField', ytdInput: 'hppNextYtdPayIn', ytdLabel: 'hppNextYtdPayLabel', ytdWarn: 'hppNextYtdPayWarn' },
});

/** What the fill under a block's source list did last, by tax year, each with a serial — shown until the block's
 *  year or source changes (`_paintHoursAct`), and written into its status region only when it is NEW, so a
 *  recalculation never re-announces it. */
const _receipts = /** @type {Map<string, { lines: string[], id: number }>} */ (new Map());
let _receiptSerial = 0;
/** What each block last showed: its year and source. */
const _shownAs = /** @type {Record<string, string>} */ ({});

/** Keep a fill's receipt lines for a tax year's block (the next render shows them). @param {string} tyLabel @param {string[]} lines */
export function setHppFillReceipt(tyLabel, lines) { _receipts.set(tyLabel, { lines, id: ++_receiptSerial }); }

/** @param {string} id */
const $ = id => document.getElementById(id);
/** Name a figure by its ROLE and year (`data-row`; paycalc-breakdown.js's header says what reads it). @param {Element|null} el @param {string} key */
const _markRow = (el, key) => { if (typeof el?.setAttribute === 'function') el.setAttribute('data-row', key); };
/** @param {string} id @param {string} text */
const _text = (id, text) => { const el = $(id); if (el) el.textContent = text; };
/** @param {string} id @param {boolean} hidden */
const _hide = (id, hidden) => { const el = $(id); if (el) el.hidden = hidden; };
/** A box's own warning line: written only when it changes, so a recalculation never re-announces it. @param {string} id @param {string} text */
const _say = (id, text) => { const el = $(id); if (el && el.textContent !== text) { el.textContent = text; el.classList.toggle('show', !!text); } };

/** "for your work from April 2025 to March 2026" — the year a premium is FOR, in words (C1). @param {TaxYear} ty */
const hppWorkSpan = ty => `April ${ty.hppPaidJan - 2} to March ${ty.hppPaidJan - 1}`;

/** The compact year a header chip shows ("25/26"). @param {TaxYear} ty */
const _chipYear = ty => (/^\d{4}\/\d{2}$/.test(ty.label) ? ty.label.slice(2) : ty.label);

// ── PART 1 — WHEN, AND FOR WHAT ──────────────────────────────────────────────────────────────────

/**
 * Part 1: the lead year in plain words, and the payslip that carries it — in the past tense once that payday has
 * passed, and pointing at the one box that matters once it can be in hand: the member has the real figure, and the
 * estimate's own questions come first on the card. @param {TaxYear} ty @param {Period|null} carrier
 * @param {boolean} confirmed its premium is typed already @param {Date} now @returns {string} HTML
 */
function hppWhenHtml(ty, carrier, confirmed, now = new Date()) {
  const typeIt = !confirmed && carrier && payslipMayBeInHand(carrier, now) ? ' Got that payslip? Type its premium below, under “When your payslip arrives”.' : '';
  const on = carrier ? `your <strong>${fdLong(carrier.payday)}</strong> payslip` : `your <strong>January ${ty.hppPaidJan}</strong> payslip`;
  if (carrier && carrier.payday <= now) {
    return `<strong>${ty.label}’s</strong> premium, for your work from ${hppWorkSpan(ty)}, was paid on ${on}.${typeIt}`;
  }
  return `Your next premium: <strong>${ty.label}’s</strong>, for your work from ${hppWorkSpan(ty)}, on ${on}.${typeIt}`;
}

/** The "How is this calculated?" note, for the lead year. @param {TaxYear} ty */
function _noteHtml(ty) {
  return `<strong>How it’s calculated (confirmed by Chiltern payroll):</strong> Your pay above basic — all your overtime, Rest Day Working, Sunday, Bank Holiday Overtime and Boxing Day pay, and the extra quarter on rostered Saturdays and bank holidays — × ${HPP_PERCENT} (that’s 4 weeks’ leave out of 52). Basic pay, London Allowance, peer training, expenses and bonuses are not included. The <strong>${ty.label}</strong> premium covers your work from ${hppWorkSpan(ty)}; Chiltern pay it in <strong>January ${ty.hppPaidJan}</strong>, and it shows as <strong>Holiday Pay Premium</strong> on that payslip. The more of that year’s payslips you enter above, the closer the estimate gets.`;
}

// ── PART 2 — HOW MUCH ────────────────────────────────────────────────────────────────────────────

/** The hours route's basis: the count, the extra pay, and what is still missing. @param {HppFigure} r @returns {string} HTML */
function _hoursBasis(r) {
  const h = r.hours, y = r.ty.label;
  const upcoming = h.pCount - h.paidCount;
  const count = upcoming > 0
    ? `${h.paidCount} paid and ${upcoming} upcoming ${h.pCount === 1 ? 'payslip' : 'payslips'} entered`
    : `${h.pCount} of ${h.total} entered`;
  let html = h.usingActuals
    ? `From your payslips · all ${h.pCount} of ${y} · ${fmt(h.totalVar)} extra pay × ${HPP_PERCENT}`
    : `From your payslips · ${count} · ${fmt(h.totalVar)} extra pay × ${HPP_PERCENT}`;
  if (!h.usingActuals && h.skipped.length === 0 && h.pCount < h.total) {
    html += ` <span class="hpp-partial-hint">${h.missingPaid.length
      ? `Not entered yet: ${fdList(h.missingPaid)}.`
      : 'You’re up to date — later payslips join the estimate as the year goes on.'}</span>`;
  }
  // The calendar holds only what was recorded in it, so a filled year can lack the very pay the premium is worked on.
  if (!h.usingActuals && !h.extraShifts) {
    html += ' <span class="hpp-partial-hint">Apart from Sundays, these payslips have no overtime or Rest Day Working in them. If you did any, add it to them: your real premium will be higher.</span>';
  }
  return html;
}

/** Why there is no figure yet, said for the source chosen. @param {HppFigure} r @returns {string} */
function _noneBasis(r) {
  const y = r.ty.label;
  if (r.choice === 'exact') return `Type your ${y} figure below.`;
  if (r.choice === 'ytd') return _ytdRefusal(r);
  const h = r.hours;
  if (h.pCount > 0) return `No overtime, Rest Day Working or other extra pay in the ${h.pCount} ${y} payslip${h.pCount === 1 ? '' : 's'} entered.`;
  if (h.total === 0) return `No payslips of yours in ${y} yet.`;
  return h.total === 1 ? `Your ${y} payslip has no hours entered yet.` : `None of your ${h.total} payslips for ${y} has hours entered yet.`;
}

/** The rough route's refusals — each names what is missing, and for which year's payslip. @param {HppFigure} r @returns {string} */
function _ytdRefusal(r) {
  const y = r.ty.label, t = r.ytd;
  if (r.ytdUnread) return `No estimate until your ${y} Year to Date figures have loaded.`;   // a named year (C10), never "this tax year's"
  if (t.taxable <= 0) return t.empty && _lastInHand(r.ty) ? `No Taxable Pay for ${y} yet — type it below.` : `No Taxable Pay for ${y} yet — see below for the payslip it comes from.`;
  if (t.early) return `Your ${y} Year to Date figures were entered before your first ${y} payslip, so they can’t be used for this. In the Year to Date Figures card on a ${y} payslip, choose which payslip they came from, or copy in the figures from your latest payslip.`;
  if (t.count === 0) return `No ${y} payslips have been paid yet, so there’s nothing to estimate from — try again once the year is under way.`;
  if (t.unpriced) return `Your Year to Date pay includes your ${fdLong(t.unpriced.payday)} payslip, which this calculator can’t estimate for your grade then, so it can’t work out the premium from it — enter the figure yourself instead.`;
  if (t.below) return 'Your Year to Date Taxable Pay looks lower than the expected basic pay, so there’s no premium to estimate from it — use your payslips in the calculator instead, or enter the figure yourself.';
  return `No premium pay in your ${y} Year to Date pay.`;
}

/** The rough route's basis, with the cautions that stay on the card (owner, 16 Nov 2026). @param {HppFigure} r @param {boolean} isLead @returns {string} HTML */
function _ytdBasis(r, isLead) {
  const t = r.ytd, y = r.ty.label;
  const yearLast = /** @type {Period|undefined} */ (periodsInTaxYear(r.ty, getPeriods()).pop());
  const part = t.upTo && yearLast && t.upTo.num < yearLast.num && payslipMayBeInHand(yearLast)
    ? ` <span class="hpp-partial-hint">It reads your figures as coming from that payslip, so it covers ${y} only up to there. If they are from a later payslip, choose it under “From which payslip?” in the Year to Date card — the Year to Date pay on your ${fdLong(yearLast.payday)} payslip covers the whole year.</span>` : '';
  const lump = t.unpricedAward
    ? ` <span class="hpp-partial-hint">This may include back pay: the pay-rise lump on your ${fdLong(t.unpricedAward.payday)} payslip is part of your Year to Date pay, and the rates needed to take it out aren’t on record, so this figure may be too high.</span>` : '';
  // Held as "Any other payslip adjustment" it is out already, so the tile asks for nothing the box's hint says to leave.
  const premium = t.unrecordedPremium && !t.before?.asAdjustment
    ? ` <span class="hpp-partial-hint">This may be a little high: your Year to Date pay includes any Holiday Pay Premium on your ${fdLong(t.unrecordedPremium.payday)} payslip. ${isLead ? 'Type it in the box below' : 'Type it under “When your payslip arrives”'} and it’s taken out.</span>`
    : isLead && t.before && t.before.amount > 0 ? ` <span class="hpp-partial-hint">The ${fmt(t.before.amount)} premium ${t.before.typed ? 'on' : 'estimated for'} your ${fdLong(t.before.payslip.payday)} payslip is taken out first.</span>` : '';
  return `Rough estimate from your Year to Date pay up to your ${fdLong(t.upTo.payday)} payslip: ${fmt(t.extra)} above basic pay and London Allowance × ${HPP_PERCENT}. It’s approximate: your own hours on each payslip give a closer figure.${part}${lump}${premium}`;
}

/** The basis line under a known figure, by where it came from. @param {HppFigure} r @param {boolean} isLead @returns {string} HTML */
function _knownBasis(r, isLead) {
  if (r.source === 'confirmed') {
    const c = hppPayslipForTaxYear(r.ty, getPeriods());
    return `Confirmed from your ${c ? fdLong(c.payday) : `January ${r.ty.hppPaidJan}`} payslip`;
  }
  if (r.source === 'exact') return 'Entered by you';
  return r.source === 'ytd' ? _ytdBasis(r, isLead) : _hoursBasis(r);
}

/** The warnings a figure carries: payslips not read, a choice not read, and — when the figure is partial — the
 *  figure the January payslip uses instead. @param {HppFigure} r @param {boolean} isLead @returns {string} HTML */
function _warnings(r, isLead) {
  let html = '';
  const s = r.hours.skipped.length;
  if (s && r.choice === 'hours' && !r.hasActual) {
    const advice = skippedAdvice({ unread: r.hours.unread, damaged: s - r.hours.unread }, { noun: 'period' });
    html += ` <span class="pay-skip-warn"><span aria-hidden="true">⚠️</span> Couldn’t read ${s} saved payslip${s > 1 ? 's' : ''}, so ${r.hours.pCount ? 'this may be too low' : 'no premium could be calculated'} — ${advice}.</span>`;
  }
  if (r.damaged) {
    html += ` <span class="pay-skip-warn"><span aria-hidden="true">⚠️</span> Your saved choice of where this figure comes from couldn’t be read, so this shows the estimate from your hours. ${r.stored > 0
      ? `Your saved figure of ${fmt(r.stored)} stays in use until you choose an option below.`
      : 'Choose an option below to keep one.'}</span>`;
  } else if (isLead && _incomplete(r)) {
    const c = hppPayslipForTaxYear(r.ty, getPeriods());
    const on = c ? `your ${fdLong(c.payday)} payslip` : `your January ${r.ty.hppPaidJan} payslip`;
    html += ` <span class="hpp-partial-hint">${c && c.payday <= new Date()
      ? `${on[0].toUpperCase()}${on.slice(1)} used ${fmt(r.stored)}, the last complete estimate, if you ticked it.`
      : `${on[0].toUpperCase()}${on.slice(1)} adds ${fmt(r.stored)}, the last complete estimate, when you tick it in its green note.`}</span>`;
  }
  return html;
}

/** A figure worked out with a payslip that could not be read, beside a COMPLETE one on record: the complete one is
 *  what the January payslip adds, so the partial is said, never headlined in green.
 *  @param {HppFigure} r */
const _incomplete = r => r.partial && !r.hasActual && !r.damaged && r.stored > 0 && fmt(r.stored) !== fmt(r.amount);

/** @typedef {{ ok: boolean, known: boolean, amount: number, source: HppFigure['source'], incomplete: boolean,
 *  damaged: boolean }} HppTileReading */
/**
 * What a block's tile HEADLINES for its year — the ONE reading of a figure, which the tile paints and the result card's
 * "Coming up" row repeats (paycalc-lumps-coming.js), so the row can never show a £ the card does
 * not: `amount` is the tile's own figure, an incomplete one included, and `incomplete` / `damaged` say the words the
 * card puts beside it. @param {HppFigure} r @param {boolean} isLead @returns {HppTileReading}
 */
export function hppTileReading(r, isLead) {
  return { ok: r.ok, known: r.source !== 'none', amount: r.amount, source: r.source,
    incomplete: isLead && _incomplete(r), damaged: r.damaged };
}

/** Part 2: the tile — green with the figure, or sunken with "Not estimated yet" (or an incomplete figure) and why.
 *  @param {HppBlock} block @param {HppFigure} r */
function _paintTile(block, r) {
  const ids = HPP_BLOCKS[block], y = r.ty.label;
  const { known, incomplete, amount } = hppTileReading(r, block === 'lead');
  $(ids.tile)?.classList.toggle('hpp-result--none', !known || incomplete);
  _text(ids.label, incomplete ? `${y} premium · from the payslips that could be read`
    : r.source === 'confirmed' ? `${y} premium · confirmed` : r.source === 'exact' ? `${y} premium · your figure` : `${y} premium`);
  const amountEl = $(ids.amount);
  _markRow(amountEl, `hpp-est-${y}`);
  if (amountEl) amountEl.textContent = known ? fmt(amount) : 'Not estimated yet';
  const basisEl = $(ids.basis);
  if (basisEl) basisEl.innerHTML = (known ? _knownBasis(r, block === 'lead') : _noneBasis(r)) + _warnings(r, block === 'lead');
}

// ── PART 3 — MAKE IT CLOSER ──────────────────────────────────────────────────────────────────────

/** Each source's current figure beside its radio ("≈ £…" — the gap between them is the clue to missing hours,
 *  C13). @param {HppBlock} block @param {HppFigure} r */
function _paintAmounts(block, r) {
  const ids = HPP_BLOCKS[block], y = r.ty.label;
  const set = (/** @type {string} */ id, /** @type {string} */ role, /** @type {string} */ txt) => {
    const el = $(id);
    if (el) { el.textContent = txt; _markRow(el, `hpp-mode-${role}-${y}`); }
  };
  set(ids.hoursAmt, 'hours', r.hours.pCount > 0 && r.hours.hpp > 0 ? `≈ ${fmt(r.hours.hpp)}` : '');
  set(ids.ytdAmt, 'ytd', !r.ytdUnread && Math.round(r.ytd.hpp * 100) > 0 ? `≈ ${fmt(r.ytd.hpp)}` : '');
  set(ids.exactAmt, 'exact', r.exact > 0 ? fmt(r.exact) : '');
  _text(ids.modeName, `Where should the ${y} estimate come from?`);
}

/** The payslips source's act: "Fill 13 payslips from your calendar", or "Fill the 7 missing from your calendar", with what it fills, and its receipt.
 *  @param {HppBlock} block @param {HppFigure} r */
function _paintHoursAct(block, r) {
  const ids = HPP_BLOCKS[block], h = r.hours;
  const missing = h.missingPaid.length;
  // The receipt belongs to the year and source it was made under: either changing on this block retires it.
  const now = `${r.ty.label}|${r.choice}`, was = _shownAs[block];
  if (was && was !== now) _receipts.delete(was.split('|')[0]);
  _shownAs[block] = now;
  const receipt = _receipts.get(r.ty.label);
  const btn = /** @type {HTMLButtonElement|null} */ ($(ids.fillBtn));
  _hide(ids.hoursWrap, r.choice !== 'hours' || missing === 0);
  if (btn && !btn.dataset.filling) {
    btn.dataset.ty = r.ty.label;
    _text(ids.fillLabel, h.pCount === 0 && h.skipped.length === 0 ? `Fill ${missing} payslip${missing === 1 ? '' : 's'} from your calendar` : `Fill the ${missing} missing from your calendar`);
  }
  const rEl = $(ids.receipt);
  if (!rEl) return;
  rEl.hidden = !receipt;
  const rid = receipt ? String(receipt.id) : '';
  if (rEl.dataset.rid === rid) return;   // the same receipt: its status region is left alone
  rEl.dataset.rid = rid;
  rEl.innerHTML = receipt ? receipt.lines.map(l => `<div>${l}</div>`).join('') : '';
}

/** The way from the rough source to the Year to Date card's "For the premium" part (the plan's §2 cross-links): a
 *  button that opens the card on screen with the cursor in its Taxable Pay box — only where that card is the block's
 *  year, so the box it opens is the one the rough route reads (wired by paycalc-money-banner.js → wireBannerTicks). */
const YTD_LINK = ' <button type="button" class="bp-ytd-link" data-hpp-ytd="here">Year to Date ›</button>';

/** The year's last payslip, when it may be in the member's hand: its Year to Date box covers the whole year.
 *  @param {TaxYear} ty @returns {Period|null} */
function _lastInHand(ty) {
  const last = /** @type {Period|undefined} */ (periodsInTaxYear(ty, getPeriods()).pop());
  return last && payslipMayBeInHand(last) ? last : null;
}

/** The rough source's act. The year's Taxable Pay is read from the Year to Date box on the year's LAST payslip, which
 *  covers the whole year: with that payslip in hand and the year's pair EMPTY, it is typed in place
 *  (paycalc-ytd-in-place.js); with figures in the pair, what is there is shown, with "From which payslip?" linked; and
 *  otherwise the payslip to copy it from is named, with a link to it when it is not the payslip on screen.
 *  @param {HppBlock} block @param {HppFigure} r @param {HppCtx} ctx */
function _paintYtdNeeds(block, r, ctx) {
  const ids = HPP_BLOCKS[block];
  const el = $(ids.ytdNeeds);
  if (!el) return;
  const last = _lastInHand(r.ty);
  const y = r.ty.label;
  const onScreen = ctx.viewedTy?.label === y ? YTD_LINK : '';
  const typeHere = !!last && !r.ytdUnread && r.ytd.empty;
  _hide(ids.ytdField, !typeHere);
  if (!typeHere) {
    // A figure typed and not saved never comes back with the box: the pair may be emptied again later.
    _say(ids.ytdWarn, '');
    const box = /** @type {HTMLInputElement|null} */ ($(ids.ytdInput));
    if (box) { box.value = ''; box.removeAttribute?.('aria-invalid'); }
  }
  if (!last) {
    el.innerHTML = `Uses the <strong>Taxable Pay</strong> in your ${y} Year to Date figures — copy it from your latest ${y} payslip into <strong>Year to Date Figures</strong>. A rough figure: the part above the basic pay and London Allowance you’d expect after pension, × ${HPP_PERCENT}.${onScreen}`;
    return;
  }
  if (typeHere) {
    _text(ids.ytdLabel, `Taxable Pay — Year to Date, on your ${fdLong(last.payday)} payslip`);
    el.innerHTML = `It’s in the <strong>Year to Date</strong> box at the bottom left of that payslip, the last of ${y}, so it covers the whole year. It’s saved as that payslip’s Year to Date figures.${onScreen}`;
    return;
  }
  if (!r.ytdUnread && r.ytd.taxable > 0) { el.innerHTML = _ytdHaveHtml(r, ctx, last); return; }
  const here = ctx.viewedP?.num === last.num;
  const link = here ? YTD_LINK : ` <a class="hpp-ytd-link" href="./paycalc.html?payday=${formatISO(last.payday)}#payslipCard">Open your ${fdLong(last.payday)} payslip</a>`;
  el.innerHTML = `Needs the <strong>Taxable Pay</strong> from your <strong>${fdLong(last.payday)}</strong> payslip — its Year to Date box covers the whole of ${y}. ${here ? 'Copy it into <strong>Year to Date Figures</strong> above.' : 'Copy it into <strong>Year to Date Figures</strong> on that payslip.'} A rough figure: the part above the basic pay and London Allowance you’d expect after pension, × ${HPP_PERCENT}.${link}`;
}

/**
 * THE PREMIUM ALREADY INSIDE THE YEAR (owner, 23 Dec 2026). A year's Taxable Pay holds the premium its own January payslip
 * paid, which was for the year before; untold, the rough route takes 7.69% of it again. The app cannot see it, so it asks —
 * optional, and on the lead block only: the block after it has its January premium typed under "When your payslip arrives".
 * Shown only once the Year to Date figure covers that payslip. @param {HppFigure} r @param {HppCtx} ctx
 */
function _paintBefore(r, ctx) {
  const b = r.choice === 'ytd' && !r.ytdUnread && r.ytd.taxable > 0 ? r.ytd.before : null;
  _hide('hppBeforeField', !b);
  if (!b) return;
  const on = `your ${fdLong(b.payslip.payday)} payslip`, input = /** @type {HTMLInputElement|null} */ ($('hppBeforeIn'));
  _text('hppBeforeLabel', `Holiday Pay Premium on ${on}`);
  if (input) {
    showTypedFigure(input, b.raw, on);
    input.disabled = ctx.hold;
  }
  const already = b.asAdjustment ? ' Already added it as <strong>Any other payslip adjustment</strong> on that payslip? Then leave this blank: it’s taken out already.' : '';
  const hint = $('hppBeforeHint');
  if (hint) hint.innerHTML = (b.typed ? 'It’s taken out of your Year to Date pay first. Clear the box if it’s wrong.'
    : `Optional. It was for ${b.ty.label} but is counted in this pay, so typing it makes the estimate closer. No <strong>Holiday Pay Premium</strong> line on that payslip? Type 0.`) + already;
}

/** What the year's pair already holds — never a box over it (call 8: a pair with anything in it is the member's) —
 *  and "From which payslip?", the anchoring picker in the Year to Date card: opened in place on a payslip of the
 *  year, or on the payslip the figures come from otherwise. @param {HppFigure} r @param {HppCtx} ctx @param {Period} last */
function _ytdHaveHtml(r, ctx, last) {
  const y = r.ty.label, from = r.ytd.early ? null : r.ytd.upTo;
  const src = from ? `, from your <strong>${fdLong(from.payday)}</strong> payslip` : ', not yet tied to a payslip';
  const link = ctx.viewedTy?.label === y
    ? ' <button type="button" class="bp-ytd-link" data-hpp-ytd="src">From which payslip? ›</button>'
    : ` <a class="bp-ytd-link" href="./paycalc.html?payday=${formatISO((from ?? last).payday)}#payslipCard">From which payslip? ›</a>`;
  return `Reads your ${y} Year to Date Taxable Pay, <strong>${fmt(r.ytd.taxable)}</strong>${src}.${link}`;
}

/** Part 3 for a block: the radios' figures, then the chosen source's act in the wrap under the list.
 *  @param {HppBlock} block @param {HppFigure} r @param {HppCtx} ctx */
function _paintSources(block, r, ctx) {
  const ids = HPP_BLOCKS[block], y = r.ty.label;
  _paintAmounts(block, r);
  _paintHoursAct(block, r);
  _hide(ids.ytdWrap, r.choice !== 'ytd');
  if (r.choice === 'ytd') _paintYtdNeeds(block, r, ctx);
  if (block === 'lead') _paintBefore(r, ctx);
  _hide(ids.exactWrap, r.choice !== 'exact');
  _text(ids.exactLabel, `Holiday Pay Premium figure for ${y}`);
  _text(ids.exactHint, `Enter the amount you know or expect for ${y} — it replaces the estimate.`);
}

// ── THE BLOCKS ───────────────────────────────────────────────────────────────────────────────────

/**
 * The lead block: part 1, the chip, parts 2 and 3, and the "How is this calculated?" note. With no year to lead
 * (a member with no year on record they can see) the card shows its header and explainer only.
 * @param {TaxYear|null} ty @param {HppFigure|null} r @param {HppCtx} ctx
 */
export function renderHppLead(ty, r, ctx) {
  const chip = $('hppYearChip');
  if (chip) chip.textContent = ty ? _chipYear(ty) : '';
  for (const id of ['hppWhen', 'hppTile', 'hppModeRow']) _hide(id, !ty || !r);
  if (!ty || !r) { for (const id of ['hppHoursWrap', 'hppYtdWrap', 'hppExactWrap', 'hppFillReceipt']) _hide(id, true); return; }
  const when = $('hppWhen');
  if (when) when.innerHTML = hppWhenHtml(ty, hppPayslipForTaxYear(ty, getPeriods()), r.hasActual);
  const note = $('hppNote');
  if (note) note.innerHTML = _noteHtml(ty);
  _paintTile('lead', r);
  _paintSources('lead', r, ctx);
}

/**
 * The "one after" block: its toggle names the year and its January ("2026/27’s premium (January 2028)"), and
 * opens that year's own parts 2 and 3. Hidden when there is no such year on record for this member.
 * @param {TaxYear|null} ty @param {HppFigure|null} r @param {HppCtx} ctx
 */
export function renderHppNext(ty, r, ctx) {
  const toggle = $('hppNextToggle');
  if (!ty || !r) {
    if (toggle) toggle.hidden = true;
    _hide('hppNextBody', true);
    return;
  }
  if (toggle) { toggle.hidden = false; toggle.dataset.year = ty.label; }   // the year "For the premium"'s link looks for
  _text('hppNextToggleLabel', `${ty.label}’s premium (January ${ty.hppPaidJan})`);
  _hide('hppNextBody', toggle?.getAttribute('aria-expanded') !== 'true');
  _paintTile('next', r);
  _paintSources('next', r, ctx);
}

/** Open or shut the "one after" block (its toggle's click). */
export function toggleHppNext() {
  const toggle = $('hppNextToggle');
  if (!toggle) return;
  const open = toggle.getAttribute('aria-expanded') !== 'true';
  toggle.setAttribute('aria-expanded', String(open));
  _hide('hppNextBody', !open);
}
