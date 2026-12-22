// @ts-check
/**
 * paycalc-result-headline.js — WHICH figure is the headline, and what it is called.
 *
 * Owns: the result card's headline label and figure, the summary rows when a confirmed payslip is on screen,
 * the breakdown button's label, the sticky bar's amount, label and accessible name, the Year to Date line
 * under the figure with its button (`renderYtdLine` / `wireYtdLine`), a payslip with no figure at all
 * (`renderUnpricedPayslip` — a role with no confirmed rates), and "Check against your payslip" under the
 * take-home tile and its share bar (`renderActualCheck`, and `wireActualCheckSpeech`, which speaks its verdict).
 * Does NOT own: any calculation (paycalc-calc.js), the breakdown rows (paycalc-breakdown.js), or the sticky
 * bar's show/hide behaviour (paycalc-sticky-total.js).
 * Edit here for: the words beside the money. Do not edit here for: the money.
 *
 * ── WHY THIS IS ITS OWN MODULE ──────────────────────────────────────────────────────────────────
 *
 * It is TWO PARALLEL BRANCHES — a confirmed payslip figure, or the calculator's estimate — WRITING THE SAME
 * SIX DOM TARGETS. That shape has one failure mode and it is silent: a target written on one path and not the
 * other keeps what the previous render left, so the screen shows one branch's number under the other branch's
 * label. Nothing throws. The figure looks right.
 *
 * **The invariant: the headline figure and the words beside it must always agree.** An actual is never called
 * an estimate and an estimate is never called an actual — they differ by real money, and the whole reason the
 * actuals overlay exists is to compare the two.
 *
 * The sticky bar names the payday because a scrolled-away £ must say WHICH payslip it belongs to (the
 * back-pay lump lands on exactly one), in two weights because one flat muted string reads as noise — on both
 * branches. It reads "Estimated · 18 Dec payslip · £3,003.16 ›": the `›` is drawn by the stylesheet,
 * and its accessible name holds the same words in the same order, then what pressing it does.
 *
 * `headlineLabels` is PURE and holds every word, so the agreement is testable without a DOM; the renderer
 * below writes every target on both paths. Tested by paycalc-result-headline.test.mjs.
 *
 * ── THE ACTUALS PATH IS DEVELOPER-ONLY, AND STAYS THAT WAY ──────────────────────────────────────
 *
 * `actual` is non-null only for a device that has imported payslip figures into localStorage, for the one
 * member gated by `isActualsDev`. The data is never served and never leaves the device
 * (.claude/rules/paycalc.md → Example payslips). This module takes the resolved value as an argument and
 * makes no decision about who may see it — the gate stays with the caller, where the identity is.
 */

import { fmt, fdShort, estimated } from './paycalc-format.js';
import { setStatus, speakAfterMount } from './status-text.js';
import { parseSmartFloatOrNull } from './number-utils.js';
import { buildActualCheck, buildActualComparison } from './paycalc-breakdown.js';
import { checkEvidence } from './paycalc-check-evidence.js';
import { openCard } from './card-collapse.js';

/**
 * The words, with no DOM and no money maths. One object per render, so a test can hold both
 * branches side by side and assert they cannot be confused for one another.
 *
 * @param {object} s
 * @param {boolean} s.hasActual        a confirmed payslip figure is on screen
 * @param {Date|null} s.payday         the period's payday, or null when no period is selected
 * @param {number} s.bpThisPeriod      back-pay lump included in the estimate (0 = none)
 * @param {number} s.hppForPeriod      holiday pay premium included in the estimate (0 = none)
 * @param {boolean} s.bpIsEstimate     the back-pay figure is not yet confirmed
 * @param {boolean} s.hppIsEstimate    the HPP figure is not yet confirmed
 * @returns {{ netLabel: string, stickyLabelHtml: string, stickyWords: string, bdBtnHtml: string }}
 */
export function headlineLabels({ hasActual, payday, bpThisPeriod = 0, hppForPeriod = 0,
                                 bpIsEstimate = false, hppIsEstimate = false }) {
    const when = payday ? fdShort(payday) : null;
    // On the bar the date never splits ("18" over "Dec" at 320px and 2× text): a no-break space inside it.
    const barWhen = when ? when.replace(' ', '\u00a0') : null;
    // The accessible name says the same thing as the visible label, built from the same branch: a
    // screen-reader user and a sighted user must not be told different things about whether the number is
    // confirmed. `stickyWords` is the strip's own label as plain text, and the bar's NAME leads with it, then
    // the amount (WCAG 2.5.3 Label in Name), so somebody driving the phone by voice says what the strip
    // shows.

    if (hasActual) {
        return {
            netLabel: '✅ Your actual take-home pay',
            // Two weights: the payslip is the load-bearing half, so it renders semibold while the
            // descriptor stays muted. App-built markup, no user content.
            stickyLabelHtml: when
                ? `<span class="s-desc">Actual · </span><span class="s-pay">${barWhen} payslip</span>`
                : '<span class="s-desc">Actual take-home</span>',
            stickyWords: when ? `Actual, ${when} payslip` : 'Actual take-home',
            // The button changes JOB, not just wording: with an actual on screen the panel below is
            // a comparison against the estimate rather than a breakdown of the figure above.
            bdBtnHtml: 'Compare with estimate <span class="bd-arrow disclosure-arrow" aria-hidden="true">▾</span>',
        };
    }

    // What the estimate INCLUDES, when it includes something a member would otherwise not expect. Only on the
    // card: the sticky strip stays compact — the payslip identity has to survive scrolling, not the
    // composition. Each part hedged by its OWN flag, never back pay's for both. In
    // words, not abbreviations: this is the page's most-read line, above any card that expands
    // "HPP", so it names the Holiday Pay Premium and says "includes" rather than "inc.".
    const parts = [
        ...(bpThisPeriod > 0 ? [estimated('back pay', bpIsEstimate)] : []),
        ...(hppForPeriod > 0 ? [estimated('Holiday Pay Premium', hppIsEstimate)] : []),
    ];
    const suffix = parts.length ? `includes ${parts.join(' and ')}` : null;

    return {
        netLabel: suffix ? `💷 Estimated take-home pay (${suffix})` : '💷 Estimated take-home pay',
        // "Estimated · 18 Dec payslip": the confidence, then WHICH payslip by its payday — never "Paid", which reads
        // as money already paid. No emoji: a glyph on navy at 13px says nothing the words do not.
        stickyLabelHtml: when
            ? `<span class="s-desc">Estimated · </span><span class="s-pay">${barWhen} payslip</span>`
            : `<span class="s-desc">${suffix ? `Estimated take-home (${suffix})` : 'Estimated take-home'}</span>`,
        stickyWords: when ? `Estimated, ${when} payslip`
            : suffix ? `Estimated take-home (${suffix})` : 'Estimated take-home',
        bdBtnHtml: 'Full pay breakdown <span class="bd-arrow disclosure-arrow" aria-hidden="true">▾</span>',
    };
}

/** The summary rows shown ONLY when a confirmed payslip is on screen — actual figures, with the
 *  calculator's own estimate beneath as the comparison the overlay exists to make. `actual.gross` is
 *  the payslip's Taxable Pay line, after the pension, so the row carries that name. Each row's `data-row` is
 *  its role, never its words (paycalc-breakdown.js's header says what reads it). */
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
 * Paint the headline. **Every target is written on both paths** — that is the contract, not a coincidence of
 * the current code: a target left unwritten on one branch keeps the other branch's value from the previous
 * render. The exceptions are `#summary` and `#netDisplay`, which the estimate path leaves to the caller
 * (paycalc-price-and-paint.js writes the figure; the ordinary summary rows are built by paycalc-breakdown.js).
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
    // setStatus on BOTH paths. What it HIDES differs: setStatus hides only a glyph in its closed vocabulary
    // (`STATUS_GLYPHS`, status-text.js) — ✅ is in it, so the actual path's glyph leaves the accessibility
    // tree; 💷 is not, so the estimate path's glyph is read. `#netLabel` is not a live region (`#netDisplay`
    // beside it is), so nothing is announced either way, and `textContent` still reads back the original
    // string on both paths.
    if (netLabel) setStatus(netLabel, L.netLabel);

    const bdBtn = byId('bdBtn');
    if (bdBtn) bdBtn.innerHTML = L.bdBtnHtml;

    const amount = fmt(actual ? actual.net : net);
    const stickyAmt = byId('stickyAmount');
    if (stickyAmt) stickyAmt.textContent = amount;

    const stickyLbl = byId('stickyLabel');
    if (stickyLbl) stickyLbl.innerHTML = L.stickyLabelHtml;

    const stickyBar = byId('stickyTotal');
    // What pressing it DOES: it scrolls to the result card and leaves the breakdown shut
    // (paycalc-sticky-total.js). No "up" or "back" (the result may be above or below), and no "tap" — a
    // keyboard reaches this bar as often as a thumb does.
    if (stickyBar) stickyBar.setAttribute('aria-label', `${L.stickyWords}, ${amount} — go to the result`);

    if (actual) {
        const netDisplay = byId('netDisplay');
        if (netDisplay) netDisplay.textContent = fmt(actual.net);
        const summary = byId('summary');
        if (summary) summary.innerHTML = actualSummaryHtml(actual, net);
    }
}

/**
 * A payslip this calculator cannot price (paycalc-grade.js → unpricedPayslipLine) has NO figure: the headline
 * and the sticky bar read "£–", the line says why in the figure's place, and `body.payslip-unpriced` hides
 * everything a figure would have fed (paycalc.css). Called on EVERY calculate() run, with '' for a payslip
 * that can be priced, so a refusal never outlives its payslip — the same both-paths contract as the headline
 * above.
 *
 * THE LABEL IS WRITTEN HERE TOO: calculate() stops before `renderResultHeadline` on this path, so "£–"
 * otherwise sat under the LAST payslip's label ("(includes back pay)"). It is the plain estimate label, with the
 * line beneath saying why it is empty.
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
 * "Check against your payslip", under the take-home tile and its share bar: the member's
 * own payslip figures set against this estimate. Shown from the payslip's CUT-OFF, because a payslip arrives before it
 * pays — `inHand`, which the caller asks of `payslipMayBeInHand` (paycalc-periods.js, whose import chain reaches the
 * SDK, so this module stays loadable in Node). The verdict names THIS estimate's tax code and pension first
 * (buildActualCheck) — the pension only until the typed pension line proves it right to the penny (owner decision;
 * paycalc-check-evidence.js) — and the other lines are compared with the SAME figures the summary rows show
 * (buildActualComparison), never guessing a cause; the payslip's pay figure is its Taxable Pay, after the pension, so
 * it is set against the summary's own "Taxable Pay" row.
 * THE VERDICT IS REPAINTED ON EVERY RUN AND IS NOT A LIVE REGION: every calculate() — a keystroke in any box, a
 * reload, another payslip — writes it, so it can never show a stale figure, and as a live region it re-announced on
 * every one of them. It is spoken from `#actualVerdictSpoken` on the check's own `change` (`wireActualCheckSpeech`).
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
  /** A typed figure, or null for a blank box OR text that is not a number ("-", ".", "abc") — never a
   *  phantom £0 row with the whole estimate as its difference.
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
 * Speak the verdict when the member COMMITS a figure in the check — the `change` of any of its boxes (leaving it, or
 * Enter), never per keystroke: typing "2800" is four calculate() runs and four verdicts, and the member wants the one.
 * By then calculate() has run on the box's `input` (autosave, paycalc-app.js), so the verdict on screen is the
 * current one. The region is emptied first and written a frame later (`speakAfterMount`), so the same verdict twice —
 * a figure retyped — is still heard; an empty verdict (the take-home box cleared) leaves it silent.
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
 * The Year to Date line under the take-home £ (owner decision). Written on EVERY run, shown or hidden — a
 * run that skipped it would leave the previous payslip's date, or lump, on screen. Whether it shows is `from`,
 * `ytdUpdateFrom`'s answer (paycalc-periods.js); the caller passes null beside a confirmed payslip. `lump` is the
 * opening a lump's payslip adds (paycalc-lumps-coming.js → ytdNudgeLump): it changes what the line says,
 * never whether it shows.
 * @param {{ payday: Date } | null} from  the payslip to copy the figures from, or null
 * @param {string} [lump]  the words naming the lump this payslip carries, or ''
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

/**
 * The line's button opens the Year to Date card, brings it into view and puts the cursor in its
 * first box, through card-collapse.js → openCard, as the `#payslipCard` deep link does.
 */
export function wireYtdLine() {
  document.getElementById('netYtdNudgeBtn')?.addEventListener('click',
    () => openCard('payslipCard', 'payslipCardBody', 'payslipCardToggle', { focusId: 'ytdPay' }));
}
