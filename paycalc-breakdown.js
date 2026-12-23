// @ts-check
/**
 * paycalc-breakdown.js — the pure HTML builders for the pay-result card, out of `calculate()` so the markup
 * is unit-testable apart from the DOM and calc phases. Each builder takes a plain params object (field names
 * match the caller's locals, so the call site is a shorthand object literal) and returns an HTML string; the
 * coordinator assigns it to the relevant element. Pure: no DOM, no Firebase.
 *
 * Do not restyle here: the template bodies are the markup the result card has always had.
 *
 * EVERY ROW CARRIES `data-row`, A ROLE KEY (`sum-tax`, `bd-rdw`…), NEVER ITS WORDS. e2e/paycalc-same-pounds.spec.js
 * records each figure under it and fails on any change of £ or of which rows render, so a release that changes
 * only words, order or disclosure can prove it moved no money. Keep the key when a row is reworded or moved; a
 * new row gets a new key, and that spec's header says how its record is re-made.
 */

import { fmt, fmtRate, decimalToHM, lumpsIncluded, listWords, HOURS_LABELS } from './paycalc-format.js';
import { readTaxCode, loanThreshold } from './paycalc-calc.js';

/** A tax code fit to quote on the page — letters and digits, which every real PAYE code is, and the slash,
 *  dash and brackets a payslip prints round a week 1 / month 1 marker ("1257L/M1", which `readTaxCode` reads
 *  on purpose) — or null. None of those characters is
 *  markup; anything else is described, never written in, so nothing typed into the box becomes markup.
 *  @param {unknown} code @returns {string|null} */
const plainTaxCode = code => typeof code === 'string' && /^[A-Z0-9][A-Z0-9()/-]{0,19}$/.test(code) ? code : null;
/** A code as a payslip prints it: the week 1 / month 1 marker is a word of its own ("1257L M1",
 *  "1257L WK1"), the slash or dash before it
 *  dropped. @param {string} code */
const shownTaxCode = code => {
    const { marker } = readTaxCode(code);
    return marker ? `${code.slice(0, code.length - marker.length)} ${marker.replace(/^[/-]/, '')}` : code;
};
/** The code without its marker, for the hints that read the code's own letters — "MONTH1" holds an O
 *  that is no typo for 0T. @param {string} plain */
const codeBase = plain => readTaxCode(plain).base;
/** Whether an unrecognised code is the look-alike: a letter O typed for a zero ("OT", "DO"), so that swapping them
 *  gives a code the calculator reads — never any code that merely holds an O ("NONE"). @param {string|null} plain */
const zeroTypedAsO = plain => !!plain && codeBase(plain).includes('O') && readTaxCode(codeBase(plain).replace(/O/g, '0')).recognised;

/**
 * What the page says when the Tax Code box holds a code `computeTax` does not recognise. Such a code is
 * priced on the standard 1257L allowance, and the "Check against your payslip" line alone is hidden until the
 * cut-off and silent until a take-home is typed — "OT" typed for 0T put the estimate £241.80 high with
 * nothing on screen to say why. So it is said under the Income Tax figure it changed (`row`, markup) and
 * under the box it was typed in (`field`, plain text that leads with the ⚠ `setStatus` keeps out of the
 * announcement).
 * @param {string} code  the code as `computeTax` read it
 * @returns {{ row: string, field: string }}
 */
export function taxCodeNotRecognised(code) {
    const plain = plainTaxCode(code);
    const hint = zeroTypedAsO(plain) ? ' 0T and D0 are written with a zero, not the letter O.'
        : plain && /^\d+$/.test(codeBase(plain)) ? ' A tax code made of numbers ends in a letter, like the L in 1257L.'
        : '';
    return {
        row: plain
            ? `Tax code <strong>${shownTaxCode(plain)}</strong> isn’t one the calculator recognises, so this uses the standard 1257L allowance — check it in Your Settings.${hint}`
            : "The tax code in Your Settings isn’t one the calculator recognises, so this uses the standard 1257L allowance — check it there.",
        field: `⚠ The calculator doesn’t recognise this tax code, so it works out your tax on the standard 1257L allowance.${hint}`,
    };
}

/**
 * Decimal hours → "Nh Mm" / "Nh" — the per-row hours label in the full breakdown. Pure. Through
 * `decimalToHM`, whose 60-minute carry it lacked: 140 − 7h 20m − 7h 40m is 124.99999999999999 in
 * floating point, and the basic-pay row read "124h 60m".
 * @param {number} h decimal hours
 * @returns {string}
 */
export function fmtHrsMins(h) {
    const hm = decimalToHM(Math.max(0, h)) ?? { h: 0, m: 0 };
    return hm.m > 0 ? `${hm.h}h ${hm.m}m` : `${hm.h}h`;
}

/**
 * The estimate summary rows (#summary): pay → back pay → HPP → pension → tax → NI → Student Loan → take-home.
 * `slLines` from `buildLoanLines`. `taxCodeRecognised` false → a line saying the figure is on the standard
 * allowance. `taxPayLimited` (`payLimited`) → check the figures. `taxYtdMisfit` (`ytdMisfit`) with `ytdFrom`
 * → the figures did not fit the code and were not used (`ytdMisfitNote`). `ytdPayoffLine` (`ytdPayoff`,
 * paycalc-ytd-payoff.js) → what the figures changed, a quiet line of its own under Income Tax that replaces the
 * row's "adjusted from payslip" tag, because it says the same thing in full. It carries NO `data-row`: it is words
 * about the Income Tax row's figure, not a figure of the take-home, so the same-£ guard (whose record a wording
 * release never edits) neither gains nor loses a key by it — its £ are held by paycalc-ytd-payoff.test.mjs and
 * e2e/paycalc-ytd-payoff.spec.js instead.
 * THE PAY AFTER THE PENSION IS "Taxable Pay" (owner decision):
 * the RPS contribution is a salary sacrifice taken off first, so Total pay less it — back pay, the premium and any
 * adjustment included, untouched by a refund — is the payslip's own Taxable Pay, the figure tax, NI and loans are
 * worked out on. Shown only when a pension is taken: with none it would repeat Total pay. Its key stays
 * `sum-after-pension`, which the same-£ guard records by.
 * @param {{
 *   _bpThisPeriod:number, _hppForPeriod:number, gross:number, grossWithBp:number,
 *   _bpIsEstimate:boolean, _hppIsEstimate:boolean, pension:number, sacGross:number,
 *   usingCumulative:boolean, tax:number, ni:number, slLines:string, net:number, taxRefund?:number,
 *   taxCode?:string, taxCodeRecognised?:boolean, taxPayLimited?:boolean,
 *   taxYtdMisfit?:{ expected:number, paid:number }|null, ytdFrom?:string, ytdPayoffLine?:string, taxStandIn?:string
 * }} d
 * @returns {string} innerHTML for #summary
 */
export function buildSummaryRows(d) {
    const {
        _bpThisPeriod, _hppForPeriod, gross, grossWithBp, _bpIsEstimate, _hppIsEstimate,
        pension, sacGross, usingCumulative, tax, ni, slLines, net, taxRefund = 0,
        taxCode = '', taxCodeRecognised = true, taxPayLimited = false, taxYtdMisfit = null, ytdFrom = '', ytdPayoffLine = '', taxStandIn = '',
    } = d;
    const codeNote = (taxCodeRecognised === false ? `<span class="sum-net-sub">${taxCodeNotRecognised(taxCode).row}</span>` : '')
        + (taxPayLimited ? '<span class="sum-net-sub">Your Year to Date figures ask for more tax than this payslip pays, so this shows only what it can — check Taxable Pay and Tax Paid against your payslip.</span>' : '')
        + (taxYtdMisfit ? `<span class="sum-net-sub" data-row="sum-tax-misfit">${ytdMisfitNote(taxYtdMisfit, taxCode, ytdFrom)}</span>` : '')
        + taxStandIn;
    return `
        ${(_bpThisPeriod > 0 || _hppForPeriod > 0)
          ? `<div class="sum-row" data-row="sum-regular"><span class="lbl">Regular pay</span><span class="val">${fmt(gross)}</span></div>
             ${_bpThisPeriod > 0 ? `<div class="sum-row sum-bp" data-row="sum-bp"><span class="lbl">Back pay lump sum (pay award)${_bpIsEstimate ? ' <span class="sum-est">(estimated)</span>' : ''}</span><span class="val">+${fmt(_bpThisPeriod)}</span></div>` : ''}
             ${_hppForPeriod > 0 ? `<div class="sum-row sum-hpp" data-row="sum-hpp"><span class="lbl">Holiday Pay Premium${_hppIsEstimate ? ' <span class="sum-est">(estimated)</span>' : ''}</span><span class="val">+${fmt(_hppForPeriod)}</span></div>` : ''}
             <div class="sum-row sum-gross" data-row="sum-total"><span class="lbl">Total pay</span><span class="val">${fmt(grossWithBp)}</span></div>`
          : `<div class="sum-row sum-gross" data-row="sum-total"><span class="lbl">Total pay</span><span class="val">${fmt(gross)}</span></div>`}
        ${pension > 0 ? `<div class="sum-row sum-ded" data-row="sum-pension"><span class="lbl">Pension contribution</span><span class="val">−${fmt(pension)}</span></div>` : ''}
        ${pension > 0 ? `<div class="sum-row sum-gross" data-row="sum-after-pension"><span class="lbl">Taxable Pay</span><span class="val">${fmt(sacGross)}</span></div>` : ''}
        <div class="sum-row sum-ded" data-row="sum-tax"><span class="lbl">Income Tax${usingCumulative && !ytdPayoffLine ? ' <span class="sum-est">adjusted from payslip</span>' : ''}${_refundNote(taxRefund)}${codeNote}</span><span class="val">−${fmt(tax)}</span></div>
        ${ytdPayoffLine ? `<div class="sum-row sum-compare sum-ytd-payoff" id="ytdPayoffLine"><span class="lbl">${ytdPayoffLine}</span></div>` : ''}
        <div class="sum-row sum-ded" data-row="sum-ni"><span class="lbl">National Insurance</span><span class="val">−${fmt(ni)}</span></div>
        ${slLines}
        <div class="sum-row sum-net" data-row="sum-net"><span class="lbl">Estimated <span class="lbl-keep">take-home</span> pay${_netNote(d) ? `<span class="sum-net-sub">${_netNote(d)}</span>` : ''}</span><span class="val">${fmt(net)}</span></div>
      `;
}

/**
 * The line under a deduction priced on a STAND-IN — last year's figure, this year's not being published yet
 * (paycalc-calc.js → "A STAND-IN"). '' when the figure is the year's own.
 * @param {{ standsIn?: string }|null|undefined} figure @param {string} what "Scottish tax bands aren’t"
 * @param {string} tyLabel
 */
export function standInNote(figure, what, tyLabel) {
    return figure?.standsIn ? `<span class="sum-net-sub">The ${tyLabel} ${what} published yet, so this uses ${figure.standsIn}’s.</span>` : '';
}

/** The Income Tax row's stand-in line, for a Scottish code only. @param {string} code @param {{ standsIn?: string }} bands @param {string} tyLabel */
export const scottishStandIn = (code, bands, tyLabel) => (readTaxCode(code).scottish ? standInNote(bands, 'Scottish tax bands aren’t', tyLabel) : '');

/**
 * The Student Loan and Postgraduate Loan rows. NEVER SILENT while a loan is active: a £0 always says why
 * (Plan 5 not repayable that year; under the threshold; or only just above, so the deduction rounds under
 * £1). One builder for both loans, so they cannot drift.
 * The stop-deducting payslip outranks the per-period skip; either covers BOTH loans, so ONE row. Its words
 * are what the payslip shows, never "repaid in full" (.claude/rules/paycalc.md → Deductions STOP).
 * The threshold is penny-floored for DISPLAY exactly as `computeSL` floors it.
 * @param {{ sacGross:number, plan:string, planLabel:string, pgLoan:boolean, slUnder:number,
 *   slPost:number, slSkip:boolean, slPaidOff:boolean, paidOffDay?:string, sl:Record<string, any>,
 *   tyLabel:string }} d  `sl` is the tax year's loan table (`getThresholds(…).sl`), which also says
 *   whether Plan 5 is repayable; `paidOffDay` names the stop-deducting payslip ('' when not found)
 * @returns {string} '' when no loan is active
 */
export function buildLoanLines({ sacGross, plan, planLabel, pgLoan, slUnder, slPost, slSkip, slPaidOff, paidOffDay = '', sl, tyLabel }) {
    const anyLoan = plan !== 'none' || pgLoan;
    // `data-row` names each row's ROLE, never its words, for e2e/paycalc-same-pounds.spec.js: both loans
    // stopped or skipped are ONE row, the Student Loan's.
    const zero = (/** @type {string} */ lbl, key = 'sum-sl') =>
        `<div class="sum-row sum-sl-zero" data-row="${key}"><span class="lbl">${lbl}</span><span class="val">£0.00</span></div>`;
    if (slPaidOff && anyLoan) return zero(`Student Loan — not deducted from your ${paidOffDay ? paidOffDay + ' payslip' : 'chosen payslip'} onwards`);
    if (slSkip && anyLoan) return zero('Student Loan — marked as not deducted on this payslip');
    const floor = (/** @type {number|undefined} */ t) => t == null ? t : loanThreshold(t);
    /** @param {string} row @param {number} amount @param {boolean} active @param {string} label
     *  @param {number|undefined} threshold @param {string|null} notAvailable @param {string} key the row's role */
    const line = (row, amount, active, label, threshold, notAvailable, key) => {
        const standIn = key === 'sum-sl' ? standInNote(sl[plan], `${planLabel} threshold isn’t`, tyLabel) : '';
        if (amount > 0) return `<div class="sum-row sum-ded" data-row="${key}"><span class="lbl">${row}${standIn}</span><span class="val">−${fmt(amount)}</span></div>`;
        if (!active) return '';
        if (notAvailable) return zero(`${row} — ${notAvailable}`, key);
        if (threshold == null) return '';
        return zero((sacGross > threshold
            ? `${row} — no deduction: your repayment is under £1 this period (pay only just exceeds the ${label} threshold, ${fmt(threshold)})`
            : `${row} — no deduction: pay after pension is under the ${label} threshold (${fmt(threshold)} per period)`) + standIn, key);
    };
    return line('Student Loan', slUnder, plan !== 'none', planLabel, floor(sl[plan]?.t),
                plan === 'plan5' && !sl.plan5 ? `Plan 5 is not repayable in ${tyLabel} (repayments begin April 2026)` : null, 'sum-sl')
         + line('Postgraduate Loan', slPost, pgLoan, 'Postgraduate Loan', floor(sl.postgrad?.t), null, 'sum-pg');
}

/**
 * The second line under Income Tax when the Year to Date figures say the year is OVER-collected. Real
 * cumulative PAYE refunds that on the payslip; the estimate deliberately does not net it into take-home (one
 * mistyped Year to Date figure would invent money), so it must say so — a bare £0 would be a silently wrong
 * answer. '' when there is nothing to say.
 * @param {number} refund
 */
function _refundNote(refund) {
    if (!(refund >= 0.005)) return '';
    return `<span class="sum-net-sub" data-row="sum-tax-refund">Your Year to Date figures suggest a tax refund of about ${fmt(refund)} may be due on this payslip — not included in this estimate.</span>`;
}

/**
 * The line under Income Tax when the Year to Date figures do not fit the tax code (owner decision):
 * computeTax did not use them, so the figure is this payslip's tax on its own, and the member is shown the
 * two numbers that disagree (read as an over-collected year, they meant no tax at all). The last sentence is
 * the case that does refund: a code raised since that payslip, typed in already — or, when LESS was paid than
 * the code takes, what to check and the case that collects. The code is quoted only when it is
 * plain letters and digits (`plainTaxCode`); markup otherwise.
 * @param {{ expected: number, paid: number }} misfit  computeTax's `ytdMisfit`
 * @param {string} code  the code as computeTax read it
 * @param {string} [from]  the payday of the payslip the figures came from, "23 Oct"; '' when unknown
 * @returns {string}
 */
export function ytdMisfitNote(misfit, code, from = '') {
    const plain = plainTaxCode(code);
    const theCode = plain ? `tax code <strong>${shownTaxCode(plain)}</strong>` : 'your tax code';
    const thePayslip = from ? `your ${from} payslip` : 'the payslip they came from';
    const head = `Your Year to Date figures don’t fit ${theCode}: it would have taken about ${fmt(misfit.expected)} by ${thePayslip}, `
        + `not ${fmt(misfit.paid)}. So this payslip’s tax is worked out on its own.`;
    // LESS PAID THAN THE CODE TAKES (owner decision) is most often a different code on that
    // payslip, or figures from another payslip than the one chosen — so the line names both first.
    // The case where payroll really is owed more, a code lowered since, comes last.
    return misfit.paid < misfit.expected
        ? `${head} Check the code on that payslip matches Your Settings, and that the figures came from it. If your code was lowered since, payroll may take more than this.`
        : `${head} If your code has just changed, payroll may give some back.`;
}

/**
 * The qualifier under the take-home figure when it carries more than the regular period. A SECOND LINE, not a
 * parenthetical: as a suffix the label wrapped into the £ figure on a real phone (paycalc.css's `gap` is the
 * other half). States BOTH estimate flags, so an estimated HPP is never called confirmed.
 * @param {{ _bpThisPeriod:number, _hppForPeriod:number, _bpIsEstimate:boolean, _hppIsEstimate:boolean }} d
 * @returns {string} '' when the figure is just the period's own pay
 */
function _netNote({ _bpThisPeriod, _hppForPeriod, _bpIsEstimate, _hppIsEstimate }) {
    return lumpsIncluded({ backPay: _bpThisPeriod, backPayIsEstimate: _bpIsEstimate, hpp: _hppForPeriod, hppIsEstimate: _hppIsEstimate });
}

/**
 * Build the full pay-breakdown rows (written into #bdRows inside #bdBody): one row per pay component present. Only components
 * with hours/amount > 0 render (matching calculate()'s per-line guards).
 * @param {{
 *   nonBhNorm:number, rate:number, gBasicNorm:number, satCapped:number, r125:number,
 *   gBasicSat:number, bhCapped:number, gBankHol:number, bhOtHrs:number, gBhOt:number,
 *   oHrs:number, gOvertime:number, rHrs:number, gRdw:number, sHrs:number, r150:number,
 *   gSunday:number, bHrs:number, r300:number, gBoxing:number, peer:number, gPeer:number,
 *   LONDON:number, otherAdj:number, slSkip:boolean, slPaidOff?:boolean, paidOffDay?:string, plan:string,
 *   pgLoan:boolean, usingCumulative:boolean, _bpThisPeriod:number, _bpIsEstimate:boolean,
 *   _hppForPeriod:number, _hppIsEstimate:boolean, ytdFrom?:string, gross?:number, grossWithBp?:number
 * }} d  with `gross` and `grossWithBp`, a ledger whose shown rows
 *   do not add to the Total pay the summary shows (buildSummaryRows' own rule) says why.
 * @returns {string} innerHTML for #bdRows (the static pension/absence notes are siblings in #bdBody)
 */
export function buildBreakdownRows(d) {
    const {
        nonBhNorm, rate, gBasicNorm, satCapped, r125, gBasicSat, bhCapped, gBankHol,
        bhOtHrs, gBhOt, oHrs, gOvertime, rHrs, gRdw, sHrs, r150, gSunday, bHrs, r300, gBoxing,
        peer, gPeer, LONDON, otherAdj, slSkip, slPaidOff = false, paidOffDay = '', plan, pgLoan, usingCumulative,
        _bpThisPeriod, _bpIsEstimate, _hppForPeriod, _hppIsEstimate, ytdFrom = '', gross, grossWithBp,
    } = d;
    const fh = fmtHrsMins;
    // EVERY rate a row multiplies by is printed to as many places as it has (fmtRate), so the row's own
    // multiplication makes the figure beside it: a payslip across a change of grade is priced at a
    // blend like £22.3225, and a premium is not whole pence even on a whole-pence grade (£21.49 × 1.25
    // = £26.8625 — "16h × £26.86" sat beside £429.80). Six places for a premium: the blend's 1.25× needs
    // them. A blend whose sevenths never end is the exception: it multiplies out to within a penny, not
    // exactly (fmtRate says why). The hours rows' badges stay to the penny — they carry no amount to
    // multiply out to.
    const fp = (/** @type {number} */ r) => fmtRate(r, 6);
    let bd = '';
    /** Every amount the ledger shows, in shown order, for the penny note at its foot. @type {number[]} */
    const shown = [gBasicNorm];
    bd += `<div class="bd-row" data-row="bd-basic"><span class="b-lbl">Basic pay — Mon–Fri (${fh(nonBhNorm)} × ${fmtRate(rate)})</span><span class="b-val">${fmt(gBasicNorm)}</span></div>`;
    if (satCapped > 0) {
        bd += `<div class="bd-row" data-row="bd-sat"><span class="b-lbl">Basic pay — Saturday (${fh(satCapped)} × ${fp(r125)})</span><span class="b-val">${fmt(gBasicSat)}</span></div>`;
        shown.push(gBasicSat);
    }
    if (bhCapped > 0) {
        bd += `<div class="bd-row" data-row="bd-bh"><span class="b-lbl">Bank Holiday Rostered (${fh(bhCapped)} × ${fp(r125)})</span><span class="b-val">${fmt(gBankHol)}</span></div>`;
        shown.push(gBankHol);
    }
    if (bhOtHrs > 0) {
        bd += `<div class="bd-row" data-row="bd-bh-ot"><span class="b-lbl">Bank Holiday Overtime (${fh(bhOtHrs)} × ${fp(r125)})</span><span class="b-val">${fmt(gBhOt)}</span></div>`;
        shown.push(gBhOt);
    }
    if (oHrs > 0) {
        bd += `<div class="bd-row" data-row="bd-ot"><span class="b-lbl">Overtime (${fh(oHrs)} × ${fp(r125)})</span><span class="b-val">${fmt(gOvertime)}</span></div>`;
        shown.push(gOvertime);
    }
    if (rHrs > 0) {
        bd += `<div class="bd-row" data-row="bd-rdw"><span class="b-lbl">Rest Day Working (${fh(rHrs)} × ${fp(r125)})</span><span class="b-val">${fmt(gRdw)}</span></div>`;
        shown.push(gRdw);
    }
    if (sHrs > 0) {
        bd += `<div class="bd-row" data-row="bd-sun"><span class="b-lbl">Sunday Working (${fh(sHrs)} × ${fp(r150)})</span><span class="b-val">${fmt(gSunday)}</span></div>`;
        shown.push(gSunday);
    }
    if (bHrs > 0) {
        bd += `<div class="bd-row" data-row="bd-boxing"><span class="b-lbl">Boxing Day Working (${fh(bHrs)} × ${fp(r300)})</span><span class="b-val">${fmt(gBoxing)}</span></div>`;
        shown.push(gBoxing);
    }
    // "Peer Training", the Hours row's own name: "Training Days" is also what the
    // Calendar calls a day a member ATTENDS training, which needs nothing here.
    if (peer > 0) {
        bd += `<div class="bd-row" data-row="bd-peer"><span class="b-lbl">Peer Training (${peer} day${peer>1?'s':''} × 2h × ${fmtRate(rate)})</span><span class="b-val">${fmt(gPeer)}</span></div>`;
        shown.push(gPeer);
    }
    bd += `<div class="bd-row" data-row="bd-london"><span class="b-lbl">London Allowance</span><span class="b-val">${fmt(LONDON)}</span></div>`;
    shown.push(LONDON);
    if (otherAdj !== 0) {
        bd += `<div class="bd-row" data-row="bd-other"><span class="b-lbl">Other payslip adjustment</span><span class="b-val">${otherAdj >= 0 ? '+' : ''}${fmt(otherAdj)}</span></div>`;   // fmt signs a negative "−£"
        shown.push(otherAdj);
    }
    // The stopped-deducting cutover outranks the one-off skip (mirrors the summary-row precedence). Worded as
    // the observable fact, never "repaid in full": a loan moved to direct debit stops being deducted while
    // still owed. It names the payslip the deductions STOPPED on, as the summary row does — "from this
    // payslip onwards" on every later payslip claimed each was the first.
    if (slPaidOff && (plan !== 'none' || pgLoan))
        bd += `<div class="bd-row" data-row="bd-note-sl"><span class="b-lbl bd-note-lbl">Student Loan — not deducted from your ${paidOffDay ? `${paidOffDay} payslip` : 'chosen payslip'} onwards</span><span class="b-val"></span></div>`;
    else if (slSkip && (plan !== 'none' || pgLoan))
        bd += `<div class="bd-row" data-row="bd-note-sl"><span class="b-lbl bd-note-lbl">Student Loan not deducted on this payslip</span><span class="b-val"></span></div>`;
    if (usingCumulative)
        bd += `<div class="bd-row" data-row="bd-note-ytd"><span class="b-lbl bd-note-lbl">Tax adjusted using Year to Date figures from your ${ytdFrom ? `${ytdFrom} payslip` : 'last payslip'}</span><span class="b-val"></span></div>`;
    if (_bpThisPeriod > 0) {
        bd += `<div class="bd-row bd-extra" data-row="bd-bp"><span class="b-lbl">Back pay lump sum (pay award)${_bpIsEstimate ? ' (estimated)' : ''}</span><span class="b-val">+${fmt(_bpThisPeriod)}</span></div>`;
        shown.push(_bpThisPeriod);
    }
    if (_hppForPeriod > 0) {
        bd += `<div class="bd-row bd-extra" data-row="bd-hpp"><span class="b-lbl">Holiday Pay Premium${_hppIsEstimate ? ' (estimated)' : ''}</span><span class="b-val">+${fmt(_hppForPeriod)}</span></div>`;
        shown.push(_hppForPeriod);
    }
    const note = breakdownRoundingNote(shown, { gross, grossWithBp, bp: _bpThisPeriod, hpp: _hppForPeriod });
    if (note) bd += `<div class="bd-row bd-round-note" data-row="bd-note-round"><span class="b-lbl bd-note-lbl">${note}</span><span class="b-val"></span></div>`;
    return bd;
}

/**
 * WHAT THIS PAYSLIP WAS GIVEN NOTHING FOR, named for the paper record.
 * The ledger omits a pay line whose hours or amount are zero (buildBreakdownRows, above), which is right on screen and
 * a gap on paper: a printed estimate kept beside the payslip could not say whether Overtime was left out or never
 * worked. So one line names every Hours row this payslip OFFERS that holds nothing, by the Hours card's own titles
 * (HOURS_LABELS and the rows below them), in the card's order. "Left empty", never "Not entered": the same sheet
 * prints "Not entered yet: 10 Apr, …" for payslips not saved, and one page does not use one phrase for two things. A bank holiday's two rows and Boxing Day are named only where the payslip has
 * one — a row the page does not show was never left out. NOTHING when "No special-rate hours on this payslip" is ticked:
 * that is the member's own statement about the payslip, and it prints as itself. Display only: it reads the figures
 * calculate() already priced and moves no £. Pure.
 * @param {{ satHrs: number, sHrs: number, bhHrs: number, bhOtHrs: number, oHrs: number, rHrs: number, bHrs: number,
 *   peer: number, otherAdj: number, hasBh: boolean, hasBox: boolean, noSpecial?: boolean }} d  the entered figures (not
 *   the capped ones), and whether the no-special-rate-hours tick is ticked
 * @returns {string[]} the names, in the Hours card's order; empty when every offered row holds a figure
 */
export function notEnteredNames({ satHrs, sHrs, bhHrs, bhOtHrs, oHrs, rHrs, bHrs, peer, otherAdj, hasBh, hasBox, noSpecial = false }) {
    if (noSpecial) return [];
    /** @type {Array<[string, number, boolean]>} */
    const rows = [
        [HOURS_LABELS.sat, satHrs, true], [HOURS_LABELS.sun, sHrs, true],
        [HOURS_LABELS.bh, bhHrs, hasBh], [HOURS_LABELS.bhOt, bhOtHrs, hasBh],
        [HOURS_LABELS.ot, oHrs, true], [HOURS_LABELS.rdw, rHrs, true], [HOURS_LABELS.box, bHrs, hasBox],
        ['Peer Training', peer, true], ['Any other payslip adjustment', otherAdj, true],
    ];
    return rows.filter(([, figure, offered]) => offered && !figure).map(([name]) => name);
}

/**
 * The ledger's "Left empty: …" row — PRINT ONLY (`.bd-not-entered`, hidden on screen by paycalc-result.css and drawn
 * on paper by paycalc-paper.css), the last row of #bdRows, so on paper it sits over the Total pay its rows would have
 * joined. On screen the Hours card shows every box itself. Its key is a note's (`bd-note-*`): it carries words, no £.
 * @param {string[]} names  notEnteredNames' answer
 * @returns {string} the row, or '' when nothing offered was left empty
 */
export function notEnteredRow(names) {
    if (!names.length) return '';
    return `<div class="bd-row bd-not-entered" data-row="bd-note-not-entered"><span class="b-lbl bd-note-lbl">Left empty: ${listWords(names)}.</span><span class="b-val"></span></div>`;
}

/**
 * The quiet line under a ledger whose shown rows do not add to the Total pay shown. Each row is rounded to the penny on its own, and Total pay rounds the sum of the UNROUNDED lines
 * (`paycalc-calc.js`), so the rows can differ from it by a penny or two — £3,946.57 of rows under £3,946.56.
 * Display only: no figure changes (rounding each line first is a pay change; owner decision). Each amount is
 * counted as `fmt` shows it (`toFixed(2)`), so the comparison is with what the member reads. Pure.
 * The Total pay shown is buildSummaryRows' own: Regular pay plus the lumps when either is ticked in, else Regular pay.
 * @param {number[]} rows  every amount the ledger shows
 * @param {{ gross?: number, grossWithBp?: number, bp: number, hpp: number }} t  the summary's two totals and the
 *   lumps that choose between them; with no `gross` (a caller with no total to compare) there is no note
 * @returns {string} the sentence, or '' when the shown rows add up
 */
export function breakdownRoundingNote(rows, { gross, grossWithBp, bp, hpp }) {
    if (gross === undefined) return '';
    const total = (bp > 0 || hpp > 0) ? (grossWithBp ?? gross) : gross;
    const pennies = (/** @type {number} */ n) => Math.round(Number(n.toFixed(2)) * 100);
    const sum = rows.reduce((acc, n) => acc + pennies(n), 0);
    return sum === pennies(total) ? ''
        : 'Each line is rounded to the penny, and the total is worked out before rounding, so the lines can differ from it by a few pence.';
}

/** The opening a gap's sentence shares: the payslip's direction and size. @param {number} diff  actual − estimate */
const gapWords = diff => `${fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than this estimate.`;
const LOOK_FURTHER = "this payslip’s hours are complete, and look for absence, back pay, a payroll correction, or a student loan deduction that isn’t on the payslip.";

/** A big or close gap under a tax code the calculator does not recognise: named as that, never as applied, with the
 *  zero-not-O hint when it holds an O, and no Year to Date advice. The pension is named on a big gap unless the typed
 *  lines prove it right (owner decision). @param {number} ad @param {string} gap @param {string|null} plainCode
 *  @param {{ pension?: number, pensionProven?: boolean }} used */
function unrecognisedCodeLine(ad, gap, plainCode, used) {
    const zeroNotO = zeroTypedAsO(plainCode) ? ' — 0T and D0 are written with a zero, not the letter O' : '';
    const notKnown = plainCode
        ? `The tax code in Your Settings, <strong>${shownTaxCode(plainCode)}</strong>, isn’t one the calculator recognises, so this estimate uses the standard allowance instead. Check it against the Tax Code on your payslip${zeroNotO}.`
        : "The tax code in Your Settings isn’t one the calculator recognises, so this estimate uses the standard allowance instead. Check it against the Tax Code on your payslip.";
    if (ad <= 25)
        return `<div class="check-actual-line check-near">Close — your payslip pays ${gap} ${notKnown}</div>`;
    const pension = used.pension;
    const pensionNote = typeof pension !== 'number' || !Number.isFinite(pension) ? ''
        : used.pensionProven ? ' Your pension matches your payslip.'
        : ` This estimate also takes ${pension > 0 ? `a pension of <strong>${fmt(pension)}</strong>` : '<strong>no pension</strong>'} — compare it with the “Smart RPS CR Scheme” line.`;
    // With the pension proven, only the code is left to be right.
    const ifRight = used.pensionProven && pensionNote ? 'If the tax code is right' : 'If both are right';
    return `<div class="check-actual-line check-near">Your payslip pays ${gap} ${notKnown}${pensionNote} ${ifRight}, check ${LOOK_FURTHER}</div>`;
}

/** A big gap's "check the settings first" sentence: the tax code ALWAYS, and the pension unless the typed lines prove
 *  it right to the penny (owner decision; paycalc-check-evidence.js). Nothing else changes.
 *  @param {string} code  the code as the sentence names it @param {number} pension  the pension this estimate took
 *  @param {boolean} proven @returns {{ ask: string, ifRight: string }} */
function settingsFirst(code, pension, proven) {
    if (proven)
        return { ask: `Your pension matches your payslip, so check the tax code first: this estimate uses ${code}. Compare it with the Tax Code on your payslip, and correct it in Your Settings.`,
                 ifRight: 'If it matches' };
    const pensionUsed = pension > 0 ? `a pension of <strong>${fmt(pension)}</strong>` : '<strong>no pension</strong>';
    return { ask: `Check two settings first: this estimate uses ${code} and ${pensionUsed}. Compare them with the Tax Code and the “Smart RPS CR Scheme” line on your payslip, and correct them in Your Settings.`,
             ifRight: 'If they match' };
}

/**
 * The "check against your payslip" line: the member types a PAID payslip's take-home and this says calmly how
 * close the estimate is. Pure; '' with no figure.
 *   < 1p   → exact match
 *   ≤ £2   → within cumulative-PAYE rounding (the payslip-regression tolerance)
 *   ≤ £25  → close; the TAX CODE first, then the Year to Date card
 *   larger → the TAX CODE and the PENSION first, then hours / absence / back pay / corrections / an undeducted loan
 * THE ESTIMATE'S OWN SETTINGS COME FIRST: a colleague £111.51 out with every hour right had no pension and
 * the default code set, and the line sent her to dead ends. They are facts about the estimate's inputs, not
 * guesses. The close band names the code alone, BEFORE the Year to Date advice: Year to Date figures make a
 * wrong code WORSE (£23.20 out without, £207.60 with) — and the advice is left out where copying them cannot help
 * the next estimate (`ytdHelpsNext` false). Only a plain alphanumeric code is quoted — nothing typed becomes markup.
 * A SETTING THE TYPED LINES PROVE RIGHT IS DROPPED (owner decision): the pension, when the payslip's
 * pension line as typed is the estimate's to the penny (`pensionProven`, paycalc-check-evidence.js). The tax code is
 * ALWAYS named. Never red: every gap is `check-near`, information, not an error.
 * A CODE THE CALCULATOR DOES NOT RECOGNISE IS NEVER QUOTED AS APPLIED (priced on the standard allowance):
 * "OT" said as applied looked like 0T and sent a member to their hours, £233.40 out. Named as unrecognised,
 * with the zero-not-O hint when it holds an O, and no Year to Date advice.
 * WHERE YEAR TO DATE FIGURES ARE IN USE, A LARGE GAP NAMES THE PAYSLIP THEY COUNT FROM: copied from a payslip
 * after the one stamped, that pay counts twice (£193.40 out). A close gap is never this cause.
 * The verdict is NOT a live region: it is repainted on every calculate() run, and spoken only on the check's
 * `change` (paycalc-result-headline.js → wireActualCheckSpeech).
 * @param {number} actual    take-home printed on the payslip (0/absent → '')
 * @param {number} estimated the app's take-home for the same payslip
 * @param {{ taxCode?: string, recognised?: boolean, pension?: number, ytdFrom?: string, pensionProven?: boolean, premiumMissing?: boolean, ytdHelpsNext?: boolean }} [used]
 *   what THIS estimate applied: the code `computeTax` read, whether it recognised it, the pension
 *   deducted, and — only when the cumulative method used Year to Date figures — the payday of the
 *   payslip they are counted from ("25 Sep"); and `pensionProven`, the typed lines' evidence; `premiumMissing`, this payslip's Holiday Pay Premium is not in the
 *   estimate; `ytdHelpsNext`, `ytdHelpsNextPayslip`'s answer (paycalc-periods.js). Absent, the lines
 *   name no setting (the generic wording); `recognised` absent is taken as recognised.
 * @returns {string}
 */
export function buildActualCheck(actual, estimated, used = {}) {
    if (!(actual > 0)) return '';
    const diff = actual - estimated;
    const ad   = Math.abs(diff);
    // The ✓ is wrapped so a screen reader is not read a tick: the verdict is spoken (wireActualCheckSpeech) from
    // its text. A pure builder returning markup is a shape `status-glyph-parity` cannot see —
    // it has no assignment target to attribute — so this one is kept right by hand.
    if (ad < 0.005)
        return `<div class="check-actual-line check-ok"><span aria-hidden="true">✓</span> Matches your payslip exactly.</div>`;
    if (ad <= 2)
        return `<div class="check-actual-line check-ok"><span aria-hidden="true">✓</span> Matches your payslip to within ${fmt(ad)} — normal payroll rounding.</div>`;
    // The one line this estimate is known to be missing, named before any setting: the premium has its own card and tick.
    // On its own: a setting named beside it as the thing to check "first" is a second first step (23 Dec 2026).
    const gap = gapWords(diff);
    if (used.premiumMissing && diff > 25)
        return `<div class="check-actual-line check-near">Your payslip pays ${gap} A January payslip usually carries the Holiday Pay Premium, and this estimate has none: start with the Holiday Pay Premium card. If the two still differ after that, this line says what to check next.</div>`;
    const knowsCode = typeof used.taxCode === 'string';
    const plainCode = knowsCode ? plainTaxCode(used.taxCode) : null;
    // Shown as a payslip prints it, because this sentence asks the member to compare the two.
    const shownCode = plainCode ? shownTaxCode(plainCode) : null;
    // A payday label the app wrote ("25 Sep"); anything else is left out rather than quoted.
    const ytdFrom = typeof used.ytdFrom === 'string' && /^[0-9]{1,2} [A-Z][a-z]{2}( [0-9]{4})?$/.test(used.ytdFrom) ? used.ytdFrom : '';
    // Each sentence is written out whole, so the words on screen can be found in this file.
    if (knowsCode && used.recognised === false) return unrecognisedCodeLine(ad, gap, plainCode, used);
    if (ad <= 25) {
        if (!knowsCode)
            return `<div class="check-actual-line check-near">Close — your payslip pays ${gap} Small gaps usually come from tax adjustments; copying your Year to Date figures brings the next estimate closer.</div>`;
        const codeCheck = plainCode
            ? `First check that this estimate’s tax code, <strong>${shownCode}</strong>, matches the Tax Code on your payslip — you can change it in Your Settings.`
            : 'First check that the tax code in Your Settings matches the Tax Code on your payslip.';
        if (ytdFrom || used.ytdHelpsNext === false)
            return `<div class="check-actual-line check-near">Close — your payslip pays ${gap} ${codeCheck} If it does, small gaps usually come from tax adjustments.</div>`;
        return `<div class="check-actual-line check-near">Close — your payslip pays ${gap} ${codeCheck} If it does, small gaps usually come from tax adjustments; copying your Year to Date figures brings the next estimate closer.</div>`;
    }
    const pension = used.pension;
    if (!knowsCode || typeof pension !== 'number' || !Number.isFinite(pension))
        return `<div class="check-actual-line check-near">Your payslip pays ${gap} Check ${LOOK_FURTHER}</div>`;
    const code = plainCode ? `tax code <strong>${shownCode}</strong>` : 'the tax code in Your Settings';
    const { ask, ifRight } = settingsFirst(code, pension, used.pensionProven === true);
    if (ytdFrom)
        return `<div class="check-actual-line check-near">Your payslip pays ${gap} ${ask} It also counts your Year to Date figures as copied from your <strong>${ytdFrom}</strong> payslip — if they came from a later one, choose that payslip in the Year to Date Figures card. If all of that matches, check ${LOOK_FURTHER}</div>`;
    return `<div class="check-actual-line check-near">Your payslip pays ${gap} ${ask} ${ifRight}, check ${LOOK_FURTHER}</div>`;
}

/**
 * The estimate-vs-payslip comparison table: one row per line the member typed (blank renders nothing — absent
 * is not a £0 claim).
 * THE DIFFERENCE STATES ITSELF AND EXPLAINS NOTHING: a confident wrong cause is worse than an honest gap;
 * causes are discussed only in the net verdict line.
 * LIKE WITH LIKE: the payslip's "Taxable Pay" comes AFTER the pension (paycalc.md → payslip line names), so
 * the estimate's `gross` is the summary's own "Taxable Pay" row — against Total pay, a perfect estimate showed
 * the whole pension as a difference.
 * @param {{ actual: {gross: number|null, pension: number|null, tax: number|null,
 *   ni: number|null, net: number|null},
 *   estimate: {gross: number, pension: number, tax: number, ni: number, net: number} }} d
 *   `gross` on both sides is Taxable Pay — the pay after the pension
 * @returns {string} '' when no line beyond net is entered
 */
export function buildActualComparison({ actual, estimate }) {
    const LINES = /** @type {const} */ ([
        ['gross',   'Taxable Pay'],
        ['pension', 'Pension contribution'],
        ['tax',     'Income Tax'],
        ['ni',      'National Insurance'],
        ['net',     'Take-home'],
    ]);
    // Only worth a TABLE when something beyond the net was typed — net alone already has its
    // verdict line, and a one-row table under it would say the same thing twice.
    const beyondNet = LINES.some(([k]) => k !== 'net' && actual[k] != null);
    if (!beyondNet) return '';
    const rows = LINES.filter(([k]) => actual[k] != null).map(([k, lbl]) => {
        const a = /** @type {number} */ (actual[k]);
        const e = estimate[k];
        const d = a - e;
        const cls = Math.abs(d) < 0.005 ? 'cmp-same' : 'cmp-diff';
        const dTxt = Math.abs(d) < 0.005 ? '—' : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}`;
        return `<tr><th scope="row">${lbl}</th><td>${fmt(e)}</td><td>${fmt(a)}</td><td class="${cls}">${dTxt}</td></tr>`;
    }).join('');
    return `<table class="actual-cmp"><caption class="sr-only">Estimate compared with your payslip</caption>
        <thead><tr><th scope="col"></th><th scope="col">Estimate</th><th scope="col">Payslip</th><th scope="col">Difference</th></tr></thead>
        <tbody>${rows}</tbody></table>`;
}

/**
 * The provenance chips under the take-home £: quiet labels naming what fed THIS number, rendered in the
 * result hero. A normal payslip renders NOTHING (the row costs no space); a chip appears only when something
 * noteworthy is inside the figure:
 *   - cumulative tax engaged (the YTD card is sharpening this payslip — names the source payslip)
 *   - the back-pay lump is ticked in (money added — `.prov-chip--add`)
 *   - the January HPP add is ticked in (money added — `.prov-chip--add`)
 *   - some hours came from the calendar pre-fill rather than typing
 * Pure; `srcLabel` is app-generated (a formatted payday), no user text.
 *
 * @param {{ usingCumulative: boolean, srcLabel?: string, bpAmount?: number, hppAmount?: number,
 *           hoursFromCalendar?: boolean }} d
 * @returns {string} innerHTML for #provChips ('' = no chips)
 */
export function buildProvChips(d) {
    let h = '';
    if (d.usingCumulative)
        h += `<span class="prov-chip">✓ Year to Date figures${d.srcLabel ? ` · from your ${d.srcLabel} payslip` : ''}</span>`;
    if (d.bpAmount && d.bpAmount > 0)
        h += `<span class="prov-chip prov-chip--add">+ ${fmt(d.bpAmount)} back pay</span>`;
    if (d.hppAmount && d.hppAmount > 0)
        h += `<span class="prov-chip prov-chip--add">+ ${fmt(d.hppAmount)} Holiday Pay Premium</span>`;
    if (d.hoursFromCalendar)
        h += `<span class="prov-chip prov-chip--calendar"><span aria-hidden="true">📅</span> Hours from calendar</span>`;
    return h;
}

/**
 * The share-of-pay bar above the summary, and its legend: the pension, each deduction and the
 * take-home as a part of the total pay. A share of £0 is not drawn — a sliver for nothing would read
 * as something — and without pay to divide there is no bar at all (null: the caller hides both). A pension larger
 * than the pay is drawn as the pay it took, all of it: never "Pension 152%".
 * @param {{ gross:number, pension:number, tax:number, ni:number, sl:number, net:number }} d
 * @returns {{ bar: string, legend: string } | null} innerHTML for #payBreakBar and #payBreakLegend
 */
export function buildBreakBar({ gross, pension, tax, ni, sl, net }) {
    if (!(gross > 0)) return null;
    const parts = /** @type {[string, number, string][]} */ ([['pbb-pension', Math.min(pension, gross), 'Pension'], ['pbb-tax', tax, 'Tax'],
        ['pbb-ni', ni, 'National Insurance'], ['pbb-sl', sl, 'Student Loan'], ['pbb-net', net, 'Take-home']]).filter(([, v]) => v > 0);
    const share = (/** @type {number} */ v, /** @type {number} */ dp) => ((v / gross) * 100).toFixed(dp);
    return {
        bar: parts.map(([cls, v]) => `<div class="pbb-seg ${cls}" style="flex-grow:${share(v, 2)}"></div>`).join(''),
        legend: parts.map(([cls, v, label]) =>
            `<span class="pbl-item"><span class="pbl-dot ${cls}"></span>${label} <strong>${share(v, 0)}%</strong></span>`).join(''),
    };
}
