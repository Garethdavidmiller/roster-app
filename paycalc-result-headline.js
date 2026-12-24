// @ts-check
/**
 * paycalc-result-headline.js — WHICH figure is the headline, and what it is called.
 *
 * Owns: the result card's headline label and figure, the summary rows when a confirmed payslip is on screen, the
 * breakdown button's label, the sticky bar's amount and names, the Year to Date line under the figure
 * (`renderYtdLine`), a payslip with no figure at all (`renderUnpricedPayslip`), and "Check against your payslip"
 * (`renderActualCheck`).
 * Does NOT own: any calculation (paycalc-calc.js), the breakdown rows (paycalc-breakdown.js), or the sticky
 * bar's show/hide behaviour (paycalc-sticky-total.js).
 *
 * TWO PARALLEL BRANCHES — a confirmed payslip figure, or the calculator's estimate — WRITE THE SAME DOM TARGETS. A
 * target written on one path only keeps what the previous render left: one branch's number under the other's label,
 * with nothing thrown. **The invariant: the headline figure and the words beside it must always agree.** An actual is
 * never called an estimate, nor an estimate an actual.
 *
 * The sticky bar names the payday, because a scrolled-away £ must say WHICH payslip it belongs to:
 * "Estimated · 18 Dec payslip · £3,003.16 ›" (the `›` is the stylesheet's).
 *
 * `headlineLabels` is PURE and holds every word. Tests: paycalc-result-headline.test.mjs.
 *
 * THE ACTUALS PATH IS DEVELOPER-ONLY, AND STAYS THAT WAY: `actual` is non-null only for the one member gated by
 * `isActualsDev`, on a device that imported payslip figures. They are never served and never leave the device
 * (.claude/rules/paycalc.md → Example payslips). The gate stays with the caller, where the identity is.
 */

import { fmt, fdShort, lumpsIncluded } from './paycalc-format.js';
import { setStatus, speakAfterMount } from './status-text.js';
import { parseSmartFloatOrNull } from './number-utils.js';
import { buildActualCheck, buildActualComparison } from './paycalc-breakdown.js';
import { checkEvidence } from './paycalc-check-evidence.js';
import { openCard } from './card-collapse.js';

/**
 * The words, with no DOM and no money maths.
 *
 * @param {object} s
 * @param {boolean} s.hasActual        a confirmed payslip figure is on screen
 * @param {Date|null} s.payday         null when no period is selected
 * @param {number} s.bpThisPeriod      back-pay lump included in the estimate (0 = none)
 * @param {number} s.hppForPeriod      holiday pay premium included in the estimate (0 = none)
 * @param {boolean} s.bpIsEstimate     the back-pay figure is not yet confirmed
 * @param {boolean} s.hppIsEstimate    the HPP figure is not yet confirmed
 * @returns {{ netLabel: string, stickyLabelHtml: string, stickyWords: string, bdBtnHtml: string }}
 */
export function headlineLabels({ hasActual, payday, bpThisPeriod = 0, hppForPeriod = 0,
                                 bpIsEstimate = false, hppIsEstimate = false }) {
    const when = payday ? fdShort(payday) : null;
    // On the bar the date never splits ("18" over "Dec" at 320px and 2× text).
    const barWhen = when ? when.replace(' ', '\u00a0') : null;
    // `stickyWords` is the strip's own label as plain text, from the same branch, so a screen-reader user is told the
    // same thing. The bar's accessible NAME leads with it (WCAG 2.5.3 Label in Name).

    if (hasActual) {
        return {
            netLabel: '✅ Your actual take-home pay',
            // Two weights: the payslip is the load-bearing half. App-built markup, no user content.
            stickyLabelHtml: when
                ? `<span class="s-desc">Actual · </span><span class="s-pay">${barWhen} payslip</span>`
                : '<span class="s-desc">Actual take-home</span>',
            stickyWords: when ? `Actual, ${when} payslip` : 'Actual take-home',
            // With an actual on screen the panel below is a comparison, not a breakdown.
            bdBtnHtml: 'Compare with estimate <span class="bd-arrow disclosure-arrow" aria-hidden="true">▾</span>',
        };
    }

    // What the estimate INCLUDES beyond the expected, each part hedged by its OWN flag. In full words, not "HPP" or
    // "inc.": this is the page's most-read line, above any card that explains them. Not on the compact sticky strip.
    const suffix = lumpsIncluded({ backPay: bpThisPeriod, backPayIsEstimate: bpIsEstimate, hpp: hppForPeriod, hppIsEstimate }) || null;

    return {
        netLabel: suffix ? `💷 Estimated take-home pay (${suffix})` : '💷 Estimated take-home pay',
        // Never "Paid", which reads as money already paid.
        stickyLabelHtml: when
            ? `<span class="s-desc">Estimated · </span><span class="s-pay">${barWhen} payslip</span>`
            : `<span class="s-desc">${suffix ? `Estimated take-home (${suffix})` : 'Estimated take-home'}</span>`,
        stickyWords: when ? `Estimated, ${when} payslip`
            : suffix ? `Estimated take-home (${suffix})` : 'Estimated take-home',
        bdBtnHtml: 'Full pay breakdown <span class="bd-arrow disclosure-arrow" aria-hidden="true">▾</span>',
    };
}

/** The summary rows shown ONLY when a confirmed payslip is on screen, with the estimate beneath to compare.
 *  `actual.gross` is the payslip's Taxable Pay line, after the pension, so the row carries that name. `data-row` is
 *  the row's role, never its words (paycalc-breakdown.js's header says what reads it). */
function actualSummaryHtml(/** @type {any} */ actual, /** @type {number} */ estimateNet) {
    return `
          <div class="sum-row sum-gross" data-row="act-taxable"><span class="lbl">Taxable Pay</span><span class="val">${fmt(actual.gross)}</span></div>
          <div class="sum-row sum-ded" data-row="act-tax"><span class="lbl">Income Tax</span><span class="val">−${fmt(actual.tax)}</span></div>
          <div class="sum-row sum-ded" data-row="act-ni"><span class="lbl">National Insurance</span><span class="val">−${fmt(actual.ni)}</span></div>
          ${actual.sl > 0 ? `<div class="sum-row sum-ded" data-row="act-sl"><span class="lbl">Student Loan</span><span class="val">−${fmt(actual.sl)}</span></div>` : ''}
          <div class="sum-row sum-net" data-row="act-net"><span class="lbl">Actual take-home</span><span class="val">${fmt(actual.net)}</span></div>
          <div class="sum-row sum-compare" data-row="act-estimate">
            <span class="lbl">Calculator estimate</span><span class="val">${fmt(estimateNet)}</span>
          </div>
        `;
}

/**
 * Paint the headline. **Every target is written on both paths** — that is the contract. The exceptions are `#summary`
 * and `#netDisplay`, which the estimate path leaves to the caller (paycalc-price-and-paint.js).
 *
 * @param {object} cfg
 * @param {any} cfg.actual        the device-local payslip record, or null for the estimate path
 * @param {number} cfg.net        the calculator's estimated take-home
 * @param {Date|null} cfg.payday
 * @param {number} [cfg.bpThisPeriod] @param {number} [cfg.hppForPeriod]
 * @param {boolean} [cfg.bpIsEstimate] @param {boolean} [cfg.hppIsEstimate]
 */
export function renderResultHeadline({ actual, net, payday, bpThisPeriod = 0, hppForPeriod = 0,
                                       bpIsEstimate = false, hppIsEstimate = false }) {
    const L = headlineLabels({ hasActual: !!actual, payday, bpThisPeriod, hppForPeriod,
                               bpIsEstimate, hppIsEstimate });
    const byId = (/** @type {string} */ id) => document.getElementById(id);

    const netLabel = byId('netLabel');
    // setStatus hides only a glyph in its closed vocabulary (`STATUS_GLYPHS`): ✅ is, 💷 is not, so the estimate's is
    // read aloud.
    if (netLabel) setStatus(netLabel, L.netLabel);

    const bdBtn = byId('bdBtn');
    if (bdBtn) bdBtn.innerHTML = L.bdBtnHtml;

    const amount = fmt(actual ? actual.net : net);
    const stickyAmt = byId('stickyAmount');
    if (stickyAmt) stickyAmt.textContent = amount;

    const stickyLbl = byId('stickyLabel');
    if (stickyLbl) stickyLbl.innerHTML = L.stickyLabelHtml;

    const stickyBar = byId('stickyTotal');
    // What pressing it DOES. No "up" or "back" (the result may be above or below), and no "tap": a keyboard reaches
    // this bar too.
    if (stickyBar) stickyBar.setAttribute('aria-label', `${L.stickyWords}, ${amount} — go to the result`);

    if (actual) {
        const netDisplay = byId('netDisplay');
        if (netDisplay) netDisplay.textContent = fmt(actual.net);
        const summary = byId('summary');
        if (summary) summary.innerHTML = actualSummaryHtml(actual, net);
    }
}

/**
 * A payslip this calculator cannot price (paycalc-grade.js → unpricedPayslipLine) has NO figure: the headline and the
 * sticky bar read "£–", the line says why, and `body.payslip-unpriced` hides everything a figure would have fed.
 * Called on EVERY calculate() run, with '' for a payslip that can be priced, so a refusal never outlives its payslip.
 *
 * THE LABEL IS WRITTEN HERE TOO: calculate() stops before `renderResultHeadline` on this path, so "£–" would otherwise
 * sit under the LAST payslip's label ("(includes back pay)").
 * @param {string} line  the refusal, or '' for a payslip that can be priced
 */
export function renderUnpricedPayslip(line) {
  document.body.classList.toggle('payslip-unpriced', !!line);
  const note = document.getElementById('unpricedPayslipNote');
  if (note) { note.textContent = line; note.hidden = !line; }
  if (!line) return;
  const netLabel = document.getElementById('netLabel');
  if (netLabel) setStatus(netLabel, headlineLabels({ hasActual: false, payday: null, bpThisPeriod: 0, hppForPeriod: 0,
    bpIsEstimate: false, hppIsEstimate: false }).netLabel);
  for (const id of ['netDisplay', 'stickyAmount']) {
    const el = document.getElementById(id);
    if (el) el.textContent = '£–';
  }
}

/**
 * "Check against your payslip": the member's own payslip figures set against this estimate. Shown from the payslip's
 * CUT-OFF (`inHand`; the caller asks `payslipMayBeInHand`, whose import chain reaches the SDK, so this module stays
 * loadable in Node). The verdict names THIS estimate's tax code and pension first (buildActualCheck) — the pension only
 * until the typed pension line proves it right to the penny (owner decision; paycalc-check-evidence.js). The other
 * lines are compared with the SAME figures the summary rows show, never guessing a cause; the payslip's pay figure is
 * its Taxable Pay, after the pension.
 * THE VERDICT IS REPAINTED ON EVERY RUN, SO IT IS NOT A LIVE REGION: it would re-announce on every keystroke. It is
 * spoken from `#actualVerdictSpoken` (`wireActualCheckSpeech`).
 * @param {{ inHand: boolean, net: number, taxCode: string, recognised: boolean, deducted: number, ytdFrom: string,
 *   estimate: { gross: number, pension: number, tax: number, ni: number, net: number }, premiumMissing?: boolean, ytdHelpsNext?: boolean }} o
 *   deducted — the pension the estimate actually took; ytdFrom — the payslip its Year to Date figures
 *   came from, '' when the cumulative method did not run; premiumMissing — this payslip's premium is not in the estimate;
 *   ytdHelpsNext — whether copying the Year to Date figures can help the next estimate (`ytdHelpsNextPayslip`)
 */
export function renderActualCheck({ inHand, net, taxCode, recognised, deducted, ytdFrom, estimate, premiumMissing = false, ytdHelpsNext = true }) {
  const wrap = document.getElementById('checkActualWrap');
  if (!wrap) return;
  wrap.hidden = !inHand;
  /** A typed figure, or null for a blank box OR text that is not a number — never a phantom £0 row.
   *  @param {string} id */
  const typed = id => {
    const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
    return el ? parseSmartFloatOrNull(el.value) : null;
  };
  const actual = inHand ? Math.max(0, typed('actualNetInput') || 0) : 0;
  const { pensionProven } = checkEvidence({ typedPension: typed('actualPensionInput'), estimatedPension: deducted });
  const verdict = document.getElementById('actualVerdict');
  if (verdict) verdict.innerHTML = buildActualCheck(actual, net, { taxCode, recognised, pension: deducted, ytdFrom, pensionProven, premiumMissing, ytdHelpsNext });
  const cmp = document.getElementById('actualCompare');
  if (cmp) {
    cmp.innerHTML = inHand ? buildActualComparison({
      actual: { gross: typed('actualGrossInput'), pension: typed('actualPensionInput'),
                tax: typed('actualTaxInput'), ni: typed('actualNiInput'), net: actual > 0 ? actual : null },
      estimate,
    }) : '';
  }
}

/** The check's boxes, whose `change` speaks the verdict. */
const CHECK_INPUTS = ['actualNetInput', 'actualGrossInput', 'actualPensionInput', 'actualTaxInput', 'actualNiInput'];

/**
 * Speak the verdict when the member COMMITS a figure in the check (`change`: leaving the box, or Enter), never per
 * keystroke. calculate() has already run on the box's `input`, so the verdict is current. The region is emptied first
 * and written a frame later (`speakAfterMount`), so the same verdict twice is still heard.
 */
export function wireActualCheckSpeech() {
  const spoken = document.getElementById('actualVerdictSpoken');
  if (!spoken) return;
  const say = () => {
    const words = (document.getElementById('actualVerdict')?.textContent ?? '').trim();
    spoken.textContent = '';
    if (words) speakAfterMount(spoken, () => setStatus(spoken, words));
  };
  for (const id of CHECK_INPUTS) document.getElementById(id)?.addEventListener('change', say);
}

/**
 * The Year to Date line under the take-home £ (owner decision). Written on EVERY run, shown or hidden, or the previous
 * payslip's date or lump stays on screen. `from` alone decides whether it shows; `lump` only what it says.
 * @param {{ payday: Date } | null} from  `ytdUpdateFrom`'s answer; null beside a confirmed payslip
 * @param {string} [lump]  the words naming the lump this payslip carries (ytdNudgeLump), or ''
 */
export function renderYtdLine(from, lump = '') {
  const line = document.getElementById('netYtdNudge');
  if (!line) return;
  line.hidden = !from;
  const when = document.getElementById('netYtdNudgeDate');
  if (when) when.textContent = from ? fdShort(from.payday) : '';
  const named = document.getElementById('netYtdNudgeLump');
  if (named) named.textContent = from ? lump : '';
}

/** The line's button opens the Year to Date card with the cursor in its first box. */
export function wireYtdLine() {
  document.getElementById('netYtdNudgeBtn')?.addEventListener('click',
    () => openCard('payslipCard', 'payslipCardBody', 'payslipCardToggle', { focusId: 'ytdPay' }));
}
