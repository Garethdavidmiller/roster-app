// @ts-check
/**
 * paycalc-hpp-view.js — THE ONE PLACE THAT DECIDES WHAT THE HOLIDAY PAY PREMIUM CARD SAYS AND ASKS (owner, 23 Dec 2026).
 *
 * Owns: `premiumView` — for one tax year, everything a block of the card shows, as plain values: part 1's sentence, the
 *   tile (its title, its figure, green or not, and the words under it), the one thing the card asks for next (`ask`), the
 *   premium already inside the year's pay (`before`), and part 4 (`confirmView`) — and `hppTileReading`, which the result
 *   card's "Coming up" row reads too.
 * Does NOT own: any figure (it reads the `HppFigure` of paycalc-hpp.js → hppFigureFor), any storage, or the page:
 *   paycalc-hpp-card.js and paycalc-hpp-confirm.js paint what this returns and decide nothing.
 *
 * WHY ONE PLACE. The premium's faults were each a situation nobody had listed — a year ended with nothing entered, a
 * premium already inside the pay, one payslip filled in later — because what to ask and what to show were decided a line
 * at a time while painting. Here a situation goes in and the whole card comes out, so
 * test-fixtures/premium-situations.mjs can list every one with what the card must say, and both this module
 * (paycalc-hpp-view.test.mjs) and the real page (e2e/paycalc-premium.spec.js) are held to that list. A new question or
 * sentence is decided here, and its situation joins the list.
 *
 * NAMED YEARS EVERYWHERE (C10): nothing here says "this year's" or "last year" — a 2026/27 payslip's card leads with
 * 2025/26, so a relative word would point at the wrong year.
 */

import { HPP_PERCENT } from './paycalc-calc.js';
import { getPeriods, payslipMayBeInHand } from './paycalc-periods.js';
import { fmt, fdList, fdLong } from './paycalc-format.js';
import { formatISO } from './date-format.js';
import { skippedAdvice } from './paycalc-unread.js';
import { hppPayslipForTaxYear, periodsInTaxYear } from './paycalc-hpp-schedule.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./paycalc-hpp.js').HppFigure} HppFigure */
/** @typedef {{ viewedTy: TaxYear|null, viewedP: Period|undefined }} OnScreen  the payslip on screen, and its year */

/**
 * WHAT THE CARD ASKS FOR NEXT — one thing, or nothing:
 *  - `fill`          the payslips with no hours can be filled from the calendar (`label`)
 *  - `taxable-here`  the year's Taxable Pay, typed on the card: its last payslip can be in hand and its pair is empty
 *  - `taxable-held`  nothing: the year's Taxable Pay is on record, and is shown with where it came from
 *  - `taxable-there` the year's Taxable Pay, on another payslip or in the Year to Date card, because its pair is part-filled
 *  - `taxable-later` the latest payslip's Taxable Pay: the year is still running
 *  - `figure`        the member's own figure
 *  - `nothing`       every payslip has its hours
 * @typedef {{ kind: 'fill'|'taxable-here'|'taxable-held'|'taxable-there'|'taxable-later'|'figure'|'nothing', label: string, html: string }} PremiumAsk
 */

/** "for your work from April 2025 to March 2026" — the year a premium is FOR, in words (C1). @param {TaxYear} ty */
const hppWorkSpan = ty => `April ${ty.hppPaidJan - 2} to March ${ty.hppPaidJan - 1}`;

/**
 * Part 1: the lead year in plain words, and the payslip that carries it — in the past tense once that payday has
 * passed, and pointing at the one box that matters once it can be in hand: the member has the real figure, and the
 * estimate's own questions come first on the card. @param {TaxYear} ty @param {Period|null} carrier
 * @param {boolean} confirmed its premium is typed already @param {Date} now @returns {string} HTML
 */
function _whenHtml(ty, carrier, confirmed, now) {
  const typeIt = !confirmed && carrier && payslipMayBeInHand(carrier, now) ? ' Got that payslip? Type its premium below, under “When your payslip arrives”.' : '';
  const on = carrier ? `your <strong>${fdLong(carrier.payday)}</strong> payslip` : `your <strong>January ${ty.hppPaidJan}</strong> payslip`;
  if (carrier && carrier.payday <= now) {
    return `<strong>${ty.label}’s</strong> premium, for your work from ${hppWorkSpan(ty)}, was paid on ${on}.${typeIt}`;
  }
  return `Your next premium: <strong>${ty.label}’s</strong>, for your work from ${hppWorkSpan(ty)}, on ${on}.${typeIt}`;
}

/** The "How is this calculated?" note, for the lead year. @param {TaxYear} ty */
export function premiumNoteHtml(ty) {
  return `<strong>How it’s calculated (confirmed by Chiltern payroll):</strong> Your pay above basic — all your overtime, Rest Day Working, Sunday, Bank Holiday Overtime and Boxing Day pay, and the extra quarter on rostered Saturdays and bank holidays — × ${HPP_PERCENT} (that’s 4 weeks' leave out of 52). Basic pay, London Allowance, peer training, expenses and bonuses are not included. The <strong>${ty.label}</strong> premium covers your work from ${hppWorkSpan(ty)}; Chiltern pay it in <strong>January ${ty.hppPaidJan}</strong>, and it shows as <strong>Holiday Pay Premium</strong> on that payslip. The more of that year’s payslips you enter above, the closer the estimate gets.`;
}

// ── HOW MUCH ─────────────────────────────────────────────────────────────────────────────────────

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

/** Why there is no figure yet, said for the source chosen. @param {HppFigure} r @param {Date} now @returns {string} */
function _noneBasis(r, now) {
  const y = r.ty.label;
  if (r.choice === 'exact') return `Type your ${y} figure below.`;
  if (r.choice === 'ytd') return _ytdRefusal(r, now);
  const h = r.hours;
  if (h.pCount > 0) return `No overtime, Rest Day Working or other extra pay in the ${h.pCount} ${y} payslip${h.pCount === 1 ? '' : 's'} entered.`;
  if (h.total === 0) return `No payslips of yours in ${y} yet.`;
  return h.total === 1 ? `Your ${y} payslip has no hours entered yet.` : `None of your ${h.total} payslips for ${y} has hours entered yet.`;
}

/** The rough route's refusals — each names what is missing, and for which year's payslip. @param {HppFigure} r @param {Date} now @returns {string} */
function _ytdRefusal(r, now) {
  const y = r.ty.label, t = r.ytd;
  if (r.ytdUnread) return `No estimate until your ${y} Year to Date figures have loaded.`;   // a named year (C10), never "this tax year's"
  if (t.taxable <= 0) return t.empty && _lastInHand(r.ty, now) ? `No Taxable Pay for ${y} yet — type it below.` : `No Taxable Pay for ${y} yet — see below for the payslip it comes from.`;
  if (t.early) return `Your ${y} Year to Date figures were entered before your first ${y} payslip, so they can’t be used for this. In the Year to Date Figures card on a ${y} payslip, choose which payslip they came from, or copy in the figures from your latest payslip.`;
  if (t.count === 0) return `No ${y} payslips have been paid yet, so there’s nothing to estimate from — try again once the year is under way.`;
  if (t.unpriced) return `Your Year to Date pay includes your ${fdLong(t.unpriced.payday)} payslip, which this calculator can’t estimate for your grade then, so it can’t work out the premium from it — enter the figure yourself instead.`;
  if (t.below) return 'Your Year to Date Taxable Pay looks lower than the expected basic pay, so there’s no premium to estimate from it — use your payslips in the calculator instead, or enter the figure yourself.';
  return `No premium pay in your ${y} Year to Date pay.`;
}

/** The rough route's basis, with the cautions that stay on the card (owner, 16 Nov 2026). @param {HppFigure} r @param {boolean} isLead @param {Date} now @returns {string} HTML */
function _ytdBasis(r, isLead, now) {
  const t = r.ytd, y = r.ty.label;
  const yearLast = /** @type {Period|undefined} */ (periodsInTaxYear(r.ty, getPeriods()).pop());
  const part = t.upTo && yearLast && t.upTo.num < yearLast.num && payslipMayBeInHand(yearLast, now)
    ? ` <span class="hpp-partial-hint">It reads your figures as coming from that payslip, so it covers ${y} only up to there. If they are from a later payslip, choose it under “From which payslip?” in the Year to Date card — the Year to Date pay on your ${fdLong(yearLast.payday)} payslip covers the whole year.</span>` : '';
  const lump = t.unpricedAward
    ? ` <span class="hpp-partial-hint">This may include back pay: the pay-rise lump on your ${fdLong(t.unpricedAward.payday)} payslip is part of your Year to Date pay, and the rates needed to take it out aren’t on record, so this figure may be too high.</span>` : '';
  // An adjustment on that payslip may BE its premium (some had put it there), and is out already; any other is not it.
  const premium = t.unrecordedPremium
    ? ` <span class="hpp-partial-hint">This may be a little high: your Year to Date pay includes any Holiday Pay Premium on your ${fdLong(t.unrecordedPremium.payday)} payslip. ${t.before?.asAdjustment ? 'Unless it’s the adjustment you added there, type it' : 'Type it'} ${isLead ? 'in the box below' : 'under “When your payslip arrives”'} and it’s taken out.</span>`
    : isLead && t.before && t.before.amount > 0 ? ` <span class="hpp-partial-hint">The ${fmt(t.before.amount)} premium ${t.before.typed ? 'on' : 'estimated for'} your ${fdLong(t.before.payslip.payday)} payslip is taken out first.</span>` : '';
  return `Rough estimate from your Year to Date pay up to your ${fdLong(t.upTo.payday)} payslip: ${fmt(t.extra)} above basic pay and London Allowance × ${HPP_PERCENT}. It’s approximate: your own hours on each payslip give a closer figure.${part}${lump}${premium}`;
}

/** The basis line under a known figure, by where it came from. @param {HppFigure} r @param {boolean} isLead @param {Date} now @returns {string} HTML */
function _knownBasis(r, isLead, now) {
  if (r.source === 'confirmed') {
    const c = hppPayslipForTaxYear(r.ty, getPeriods());
    return `Confirmed from your ${c ? fdLong(c.payday) : `January ${r.ty.hppPaidJan}`} payslip`;
  }
  if (r.source === 'exact') return 'Entered by you';
  return r.source === 'ytd' ? _ytdBasis(r, isLead, now) : _hoursBasis(r);
}

/** The warnings a figure carries: payslips not read, a choice not read, and — when the figure is partial — the
 *  figure the January payslip uses instead. @param {HppFigure} r @param {boolean} isLead @param {Date} now @returns {string} HTML */
function _warnings(r, isLead, now) {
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
    html += ` <span class="hpp-partial-hint">${c && c.payday <= now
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

/**
 * THE TILE: the figure or "Not estimated yet", its title, and every word under it. `green` is a figure the member can
 * rely on: never one worked out with a payslip missing beside a complete one on record, which is said, not headlined.
 * @param {HppFigure} r @param {boolean} isLead @param {Date} now
 */
function _tile(r, isLead, now) {
  const y = r.ty.label, { known, incomplete, amount } = hppTileReading(r, isLead);
  return {
    green: known && !incomplete,
    title: incomplete ? `${y} premium · from the payslips that could be read`
      : r.source === 'confirmed' ? `${y} premium · confirmed` : r.source === 'exact' ? `${y} premium · your figure` : `${y} premium`,
    figure: known ? fmt(amount) : 'Not estimated yet',
    basis: (known ? _knownBasis(r, isLead, now) : _noneBasis(r, now)) + _warnings(r, isLead, now),
  };
}

// ── WHAT THE CARD ASKS FOR ───────────────────────────────────────────────────────────────────────

/** The way from the rough source to the Year to Date card's "For the premium" part (the plan's §2 cross-links): a
 *  button that opens the card on screen with the cursor in its Taxable Pay box — only where that card is the block's
 *  year, so the box it opens is the one the rough route reads (wired by paycalc-money-banner.js → wireBannerTicks). */
const YTD_LINK = ' <button type="button" class="bp-ytd-link" data-hpp-ytd="here">Year to Date ›</button>';

/** The year's last payslip, when it may be in the member's hand: its Year to Date box covers the whole year.
 *  @param {TaxYear} ty @param {Date} now @returns {Period|null} */
function _lastInHand(ty, now) {
  const last = /** @type {Period|undefined} */ (periodsInTaxYear(ty, getPeriods()).pop());
  return last && payslipMayBeInHand(last, now) ? last : null;
}

/** What the year's pair already holds — never a box over it (call 8: a pair with anything in it is the member's) —
 *  and "From which payslip?", the anchoring picker in the Year to Date card: opened in place on a payslip of the
 *  year, or on the payslip the figures come from otherwise. @param {HppFigure} r @param {OnScreen} on @param {Period} last */
function _ytdHaveHtml(r, on, last) {
  const y = r.ty.label, from = r.ytd.early ? null : r.ytd.upTo;
  const src = from ? `, from your <strong>${fdLong(from.payday)}</strong> payslip` : ', not yet tied to a payslip';
  const link = on.viewedTy?.label === y
    ? ' <button type="button" class="bp-ytd-link" data-hpp-ytd="src">From which payslip? ›</button>'
    : ` <a class="bp-ytd-link" href="./paycalc.html?payday=${formatISO((from ?? last).payday)}#payslipCard">From which payslip? ›</a>`;
  return `Reads your ${y} Year to Date Taxable Pay, <strong>${fmt(r.ytd.taxable)}</strong>${src}.${link}`;
}

/** The rough source's ask. The year's Taxable Pay is read from the Year to Date box on the year's LAST payslip, which
 *  covers the whole year: with that payslip in hand and the year's pair EMPTY, it is typed in place
 *  (paycalc-ytd-in-place.js); with Taxable Pay in the pair, it is shown, with "From which payslip?" linked; and
 *  otherwise the payslip to copy it from is named, with a link to it when it is not the payslip on screen.
 *  @param {HppFigure} r @param {OnScreen} on @param {Date} now @returns {PremiumAsk} */
function _askTaxable(r, on, now) {
  const last = _lastInHand(r.ty, now), y = r.ty.label;
  const onScreen = on.viewedTy?.label === y ? YTD_LINK : '';
  if (!last) {
    return { kind: 'taxable-later', label: '', html: `Uses the <strong>Taxable Pay</strong> in your ${y} Year to Date figures — copy it from your latest ${y} payslip into <strong>Year to Date Figures</strong>. A rough figure: the part above the basic pay and London Allowance you’d expect after pension, × ${HPP_PERCENT}.${onScreen}` };
  }
  if (!r.ytdUnread && r.ytd.empty) {
    return { kind: 'taxable-here', label: `Taxable Pay — Year to Date, on your ${fdLong(last.payday)} payslip`,
      html: `It’s in the <strong>Year to Date</strong> box at the bottom left of that payslip, the last of ${y}, so it covers the whole year. It’s saved as that payslip’s Year to Date figures.${onScreen}` };
  }
  if (!r.ytdUnread && r.ytd.taxable > 0) return { kind: 'taxable-held', label: '', html: _ytdHaveHtml(r, on, last) };
  const here = on.viewedP?.num === last.num;
  const link = here ? YTD_LINK : ` <a class="hpp-ytd-link" href="./paycalc.html?payday=${formatISO(last.payday)}#payslipCard">Open your ${fdLong(last.payday)} payslip</a>`;
  return { kind: 'taxable-there', label: '', html: `Needs the <strong>Taxable Pay</strong> from your <strong>${fdLong(last.payday)}</strong> payslip — its Year to Date box covers the whole of ${y}. ${here ? 'Copy it into <strong>Year to Date Figures</strong> above.' : 'Copy it into <strong>Year to Date Figures</strong> on that payslip.'} A rough figure: the part above the basic pay and London Allowance you’d expect after pension, × ${HPP_PERCENT}.${link}` };
}

/** The one thing the card asks for, for the source chosen. @param {HppFigure} r @param {OnScreen} on @param {Date} now @returns {PremiumAsk} */
function _ask(r, on, now) {
  const y = r.ty.label;
  if (r.choice === 'ytd') return _askTaxable(r, on, now);
  if (r.choice === 'exact') return { kind: 'figure', label: `Holiday Pay Premium figure for ${y}`, html: `Enter the amount you know or expect for ${y} — it replaces the estimate.` };
  const missing = r.hours.missingPaid.length, none = r.hours.pCount === 0 && r.hours.skipped.length === 0;
  if (missing === 0) return { kind: 'nothing', label: '', html: '' };
  return { kind: 'fill', html: '', label: none ? `Fill ${missing} payslip${missing === 1 ? '' : 's'} from your calendar` : `Fill the ${missing} missing from your calendar` };
}

/**
 * THE PREMIUM ALREADY INSIDE THE YEAR (owner, 23 Dec 2026). A year's Taxable Pay holds the premium its own January payslip
 * paid, which was for the year before; untold, the rough route takes 7.69% of it again. The app cannot see it, so it asks —
 * optional, and on the lead block only: the block after it has its January premium typed under "When your payslip arrives".
 * Asked only once the Year to Date figure covers that payslip.
 * @param {HppFigure} r @returns {{ on: string, label: string, raw: string|null, html: string }|null}
 */
function _before(r) {
  const b = r.choice === 'ytd' && !r.ytdUnread && r.ytd.taxable > 0 ? r.ytd.before : null;
  if (!b) return null;
  const on = `your ${fdLong(b.payslip.payday)} payslip`;
  // Taken out ONCE: with no figure here an adjustment holding it is enough; with one, typed or estimated, both would come out.
  const already = !b.asAdjustment ? '' : b.amount > 0
    ? ' Added it as <strong>Any other payslip adjustment</strong> on that payslip as well? Remove it there, or it’s taken out twice.'
    : ' Already added it as <strong>Any other payslip adjustment</strong> on that payslip? Then leave this blank: it’s taken out already.';
  return { on, label: `Holiday Pay Premium on ${on}`, raw: b.raw,
    html: (b.typed ? 'It’s taken out of your Year to Date pay first. Clear the box if it’s wrong.'
      : `Optional. It was for ${b.ty.label} but is counted in this pay, so typing it makes the estimate closer. No <strong>Holiday Pay Premium</strong> line on that payslip? Type 0.`) + already };
}

/** Each source's current figure beside its radio — "≈ £…", the gap between them being the clue to missing hours (C13).
 *  @param {HppFigure} r */
function _amounts(r) {
  return {
    hours: r.hours.pCount > 0 && r.hours.hpp > 0 ? `≈ ${fmt(r.hours.hpp)}` : '',
    ytd: !r.ytdUnread && Math.round(r.ytd.hpp * 100) > 0 ? `≈ ${fmt(r.ytd.hpp)}` : '',
    exact: r.exact > 0 ? fmt(r.exact) : '',
  };
}

/**
 * EVERYTHING ONE BLOCK OF THE CARD SHOWS for its tax year.
 * @param {HppFigure} r the year's figure (hppFigureFor) @param {{ isLead: boolean, viewedTy?: TaxYear|null, viewedP?: Period, now?: Date }} o
 */
export function premiumView(r, { isLead, viewedTy = null, viewedP = undefined, now = new Date() }) {
  return {
    when: isLead ? _whenHtml(r.ty, hppPayslipForTaxYear(r.ty, getPeriods()), r.hasActual, now) : '',
    tile: _tile(r, isLead, now),
    source: r.choice,
    amounts: _amounts(r),
    ask: _ask(r, { viewedTy, viewedP }, now),
    before: isLead ? _before(r) : null,
  };
}
/** @typedef {ReturnType<typeof premiumView>} PremiumView */

// ── WHEN YOUR PAYSLIP ARRIVES ────────────────────────────────────────────────────────────────────

/** The estimate's name in the rows, by where it came from. @param {'hours'|'ytd'|'exact'} choice */
const _estimateName = choice => (choice === 'ytd' ? 'Rough estimate' : choice === 'exact' ? 'Your figure' : 'Estimate from your payslips');

/**
 * The difference between the payslip's premium and the estimate, in words: "£154.26 less", "£12.00 more" or "the
 * same" under a penny — never a bare minus sign. Null with no estimate to compare.
 * WHY is said only where it can be true: missing payslips make the estimate from hours too LOW, never too high, and
 * neither the rough estimate nor the member's own figure is worked out from them.
 * @param {number} estimate @param {number} payslip @param {'hours'|'ytd'|'exact'} [choice] where the estimate came from
 * @returns {{ short: string, sentence: string }|null}
 */
export function hppDifference(estimate, payslip, choice = 'hours') {
  if (!(estimate > 0)) return null;
  const gap = Math.round((payslip - estimate) * 100) / 100;
  if (Math.abs(gap) < 0.01) return { short: 'the same', sentence: 'Your payslip’s premium matches the estimate.' };
  const word = gap < 0 ? 'less' : 'more';
  const why = choice === 'ytd' ? ' The rough estimate is only approximate.'
    : choice === 'hours' && gap > 0 ? ' Payroll works it out from all your pay; a gap usually means payslips, or overtime, that aren’t entered here.'
    : ' Payroll works it out from all your pay.';
  return { short: `${fmt(Math.abs(gap))} ${word}`,
    sentence: `Your payslip’s premium is ${fmt(Math.abs(gap))} ${word} than the estimate.${why}` };
}

/**
 * Part 4 for the lead year: before its January payslip can be in hand, one sentence saying when the box opens; from its
 * cut-off (`payslipMayBeInHand`, the app's one rule), or whenever a figure is stored — a wrong figure is never locked in —
 * the box; and once a figure is in it, the rows: the estimate (named by its source, "—" with none), the payslip's figure,
 * and the difference in words.
 * @param {HppFigure} r @param {Date} [now]
 */
export function confirmView(r, now = new Date()) {
  const carrier = hppPayslipForTaxYear(r.ty, getPeriods());
  const open = !!(carrier && payslipMayBeInHand(carrier, now)) || (r.actualRaw != null && r.actualRaw.trim() !== '');
  const on = carrier ? `your ${fdLong(carrier.payday)} payslip` : `your January ${r.ty.hppPaidJan} payslip`;
  const est = r.estimate > 0 ? r.estimate : 0;
  const diff = r.hasActual ? hppDifference(est, r.actual, r.choice) : null;
  return {
    open, on, raw: r.actualRaw,
    opens: open ? '' : carrier
      ? `From ${fdLong(carrier.cutoff)}, when ${on} can be in your hand, type its premium here to see it beside the estimate.`
      : `Once ${on} arrives, type its premium here to see it beside the estimate.`,
    label: `Holiday Pay Premium on ${on}`,
    hint: r.hasActual ? 'Clear the box to go back to the estimate.'
      : 'Find the <strong>Holiday Pay Premium</strong> line on that payslip and type it here.',   // the label above names it
    rows: r.hasActual ? {
      estimateName: _estimateName(r.choice), estimate: est > 0 ? fmt(est) : '—', payslip: fmt(r.actual), diff: diff ? diff.short : '—',
      hint: `${diff ? `${diff.sentence} ` : ''}It joins your take-home only when you tick it in the green note on that payslip.`,
    } : null,
  };
}
