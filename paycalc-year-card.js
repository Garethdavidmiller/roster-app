// @ts-check
/**
 * paycalc-year-card.js — the "This tax year so far" sidebar card, and the fill-the-year control beside its
 * "Not entered yet" line.
 *
 *  - ONE QUIET LINE says how much of the year is in: the count, the payslips NAMED (dates make it actionable) and the
 *    act. Never an amber count pill and a full-width button, which read as "your estimate is incomplete" when the
 *    take-home is whole without them.
 *  - THE BUTTON acts in place. No confirm — it cannot overwrite anything (paycalc-fill-year.js rule 1) — and a receipt
 *    afterwards that says which.
 *  - THE FROM-ZERO STATE. With nothing entered but paid periods waiting, the head and the line render without totals,
 *    rather than hide the button from the member it helps most.
 *  - THE POST-FILL ORDER: reset the suggestion module (so a fetch the loop abandoned writes nothing) and re-fetch the
 *    ON-SCREEN period's recorded changes, which the reset forgot; hand the receipt to the coordinator (which reloads
 *    the visible form if filled, then recalculates — re-rendering this block WITH the receipt); refresh the hint bar.
 *
 * The fill's RULES live in paycalc-fill-year.js; this module renders and sequences.
 */

import { londonNow } from './date-format.js';
import { computeYearSoFar } from './paycalc-year-summary.js';
import { getPeriods, viewedPeriod, CONFIG } from './paycalc-periods.js';
import { periodsInTaxYear, hppPaidInTaxYear } from './paycalc-hpp-schedule.js';
import { readPayslipHpp } from './paycalc-hpp-reads.js';
import { getLoggedMember, getProRateFactor, isPeriodPriced } from './paycalc-settings.js';
import { readSavedPeriod, periodKey } from './paycalc-migrations.js';
import { getRosterSuggestion, fetchOverridesForPeriod, resetOverrides } from './paycalc-roster-suggestions.js';
import { updateRosterHint } from './paycalc-roster-hint.js';
import { snapKey } from './paycalc-hours-rows.js';
import { fillYearFromCalendar, fillYearReceipt, answerWithin, FETCH_TIMEOUT_MS } from './paycalc-fill-year.js';
import { fmt, fdList, fdShort, unpricedLeftOut } from './paycalc-format.js';
import { skippedAdvice } from './paycalc-unread.js';
import { paySetBothVerified, unreadNow } from './paycalc-store.js';
import { setHtml } from './paycalc-inputs.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

/** @type {{ tyLabel: string, lines: string[] }|null} last fill's receipt: shown under ITS tax year only, and kept for
 *  the visit */
let _receipt = null;
/** @type {any} the args of the last render, so the fill handler acts on what is on screen */
let _lastArgs = null;
/** @type {((r: any) => void)|null} */
let _afterFill = null;
/** The coordinator's other hooks (`initYearCard`). @type {{ wrote: (r: any) => void, readCalendar: () => Promise<unknown>, unsaved: (pNum: number) => boolean }|null} */
let _page = null;
let _filling = false;
/** How long any one fetch may hold the fill — the loop's and the re-fetch after it alike. */
let _fetchTimeoutMs = FETCH_TIMEOUT_MS;

/**
 * Wire the card once (delegated: every calculate replaces the block's children).
 * @param {{ wrote: (r: any) => void, readCalendar: () => Promise<unknown>, unsaved: (pNum: number) => boolean,
 *   afterFill: (r: any) => void, fetchTimeoutMs?: number }} cfg  the coordinator's: `wrote` — reload the visible form if it
 *   was filled, AT ONCE, or a figure typed during the read after it is asked about as "another tab"'s; `readCalendar` — the
 *   payslip on screen's own background read, which shows what it finds; `unsaved` — are there figures typed on this
 *   payslip that storage does not hold?; `afterFill` — recalculate. `fetchTimeoutMs` is for tests.
 */
export function initYearCard({ afterFill, fetchTimeoutMs, ...page }) {
    _afterFill = afterFill;
    _page = page;
    _fetchTimeoutMs = fetchTimeoutMs ?? FETCH_TIMEOUT_MS;
    const el = document.getElementById('ytdYearSoFar');
    el?.addEventListener('click', (e) => {
        const btn = /** @type {HTMLButtonElement|null} */ (/** @type {Element} */ (e.target).closest('#fillYearBtn'));
        if (btn && !_filling) _runFill(btn);
    });
}

/**
 * Render the block — the sums, plus the fill control and the from-zero state.
 * @param {{ ty: any, plan: string, pgLoan: boolean, slPaidOffFromP: number,
 *   bpLump: {pNum: number, amount: number}|null }} args
 */
export function renderYearCard({ ty, plan, pgLoan, slPaidOffFromP, bpLump }) {
    const el = document.getElementById('ytdYearSoFar');
    if (!el) return;
    _lastArgs = { ty, plan, pgLoan, slPaidOffFromP, bpLump };
    const taxCode = (/** @type {HTMLInputElement} */ (document.getElementById('taxCode'))?.value || '1257L');
    // The HPP landing INSIDE this tax year is the PRIOR year's premium, on this window's January payslip. CHECKED: a
    // refused read is said, never priced as "no premium" (paycalc-unread.js rule 1).
    const _ysHpp = hppPaidInTaxYear(ty, getPeriods(), CONFIG.TAX_YEARS);
    const _ysHppRead = _ysHpp ? readPayslipHpp(_ysHpp.payslip) : null;
    const hppUnread = !!_ysHppRead && !_ysHppRead.ok;
    const hppLump = (_ysHppRead?.ok && _ysHppRead.included && _ysHppRead.amount > 0) ? { amount: _ysHppRead.amount } : null;
    const y = computeYearSoFar(ty, { taxCode, plan, pgLoan, slPaidOffFromP, bpLump, hppLump });

    // While a fill runs, the rebuilt button keeps saying what it is doing. While the page is UNREAD it is drawn locked
    // and marked, as paintUnread locks the one it finds, so a read that works releases it.
    const lockAttr = _filling ? ' disabled' : unreadNow() ? ' disabled data-unread-lock="1"' : '';
    const fillControl = y.missing.length
        ? ` <button type="button" id="fillYearBtn" class="yearso-act"${lockAttr}>`
          + (_filling ? 'Filling from your calendar…' : 'Fill these from your calendar')
          + '</button>'
        : '';
    // tabindex="-1": focus can be MOVED to the receipt (see _restoreFocus), never tabbed to.
    const receiptHtml = (_receipt && _receipt.tyLabel === ty.label)
        ? `<div class="yearso-receipt" role="status" tabindex="-1">${_receipt.lines.map(l => `<div>${l}</div>`).join('')}</div>`
        : '';
    /** Paydays in words; a date never breaks across a line: no-break spaces. @param {Date[]} days */
    const named = days => fdList(days).replace(/(\d) /g, '$1\u00a0');
    /** The payslips no figure here could count, NAMED with what to do, as the premium card names them; '' for none. @param {string} so what it means here */
    const leftOut = so => (y.skipped.length ? `<div class="yearso-proj pay-skip-warn"><span aria-hidden="true">⚠</span> Couldn’t read ${y.skipped.length} saved payslip${y.skipped.length > 1 ? 's' : ''} (${named(y.skipped)}), ${so} — ${skippedAdvice({ unread: y.unread, damaged: y.skipped.length - y.unread })}.</div>` : '');
    const hadFocus = _focusHeld(el);
    // THE QUIET LINE — never a £, so the totals above it are exactly the figures they were.
    const line = `<div class="yearso-proj yearso-line">${y.entered} of ${y.paid} paid payslip${y.paid !== 1 ? 's' : ''} entered.`
        + (y.missing.length ? ` Not entered yet: ${named(y.missing)}.` : '') + fillControl + '</div>';

    // FROM-ZERO: nothing READABLE entered, but paid periods are waiting. A year holding only UNREADABLE payslips lands
    // here too, rather than drawing £0.00 totals about pay nobody could read.
    if (!y.entered) {
        if (!y.missing.length && !receiptHtml && !y.skipped.length) { el.hidden = true; setHtml(el, ''); return; }
        el.hidden = false;
        setHtml(el,
            '<div class="yearso-head">This tax year so far</div>' + line +
            leftOut('so there is nothing to total yet') +
            receiptHtml);
        _restoreFocus(el, hadFocus);
        return;
    }
    el.hidden = false;
    // `data-row` is each total's ROLE, never its words (paycalc-breakdown.js's header).
    const row = /** @param {string} lbl @param {number} val @param {string} key */ (lbl, val, key) =>
        `<div class="yearso-row" data-row="${key}"><span class="lbl">${lbl}</span><span class="val">≈ ${fmt(val)}</span></div>`;
    setHtml(el,
        '<div class="yearso-head">This tax year so far</div>' +
        // Said because the Year to Date card asks for "Taxable Pay" and "Tax Paid": copying THESE there would feed the
        // estimate back to itself.
        `<div class="yearso-proj">Added up from what you’ve entered here — not the figures printed on your payslip.</div>` +
        row('Taxable Pay', y.taxable, 'yso-taxable') + row('Income Tax', y.tax, 'yso-tax') + row('National Insurance', y.ni, 'yso-ni') +
        (y.sl > 0 ? row('Student Loan', y.sl, 'yso-sl') : '') +
        row('Take-home', y.net, 'yso-net') +
        line +
        // Labelled rough: it assumes the rest of the year looks like the entered payslips. With every payslip entered
        // there is no "rest", so it is not said.
        (y.entered < y.employed
            ? `<div class="yearso-proj" data-row="yso-projected">If the rest of ${ty.label} looks similar: take-home ≈ <strong>${fmt(y.projectedNet)}</strong> for the year (rough — based on your entered payslips).</div>`
            : '') +
        leftOut('so these totals may be too low') +
        (hppUnread ? '<div class="yearso-proj pay-skip-warn"><span aria-hidden="true">⚠</span> Couldn’t read your January payslip’s Holiday Pay Premium, so these figures may leave it out.</div>' : '') +
        // Payslips under a role with no rates are in none of the figures — said, not hidden. No tax year beside the
        // count: "4 2026/27 payslips" reads as two numbers.
        (y.unpriced ? `<div class="yearso-proj">${unpricedLeftOut(y.unpriced)}</div>` : '') +
        receiptHtml);
    _restoreFocus(el, hadFocus);
}

/** The next render brings the receipt, and focuses it (see _focusIsFree). */
let _focusReceiptNext = false;

/** Was focus inside the block a rebuild is about to replace? @param {any} el */
function _focusInside(el) {
    const a = typeof document !== 'undefined' ? document.activeElement : null;
    return !!(a && el && typeof el.contains === 'function' && el.contains(a));
}

/**
 * Which control a rebuild is about to take focus from, or null when focus is outside the block. @param {any} el
 * @returns {'receipt'|'other'|null}
 */
function _focusHeld(el) {
    if (!_focusInside(el)) return null;
    return typeof el.querySelector === 'function' && el.querySelector('.yearso-receipt') === document.activeElement
        ? 'receipt' : 'other';
}

/**
 * May the end of a fill move focus to its receipt? Only when focus is on the page body or still in this block: a member
 * who went on to another field keeps their place.
 */
function _focusIsFree() {
    if (typeof document === 'undefined') return false;
    const a = document.activeElement;
    return !a || a === document.body || _focusInside(document.getElementById('ytdYearSoFar'));
}

/**
 * FOCUS SURVIVES THE REBUILD: innerHTML drops a focused button's focus to the body. It goes back to the button, or at
 * the end of a fill to the receipt, whose words are then read out (a status region inserted already filled often is
 * not). Not only after a keyboard start: Safari does not focus a tapped button. A receipt that has focus KEEPS it.
 * @param {any} el @param {'receipt'|'other'|null} hadFocus  what `_focusHeld` saw before the rebuild
 */
function _restoreFocus(el, hadFocus) {
    const toReceipt = _focusReceiptNext || hadFocus === 'receipt';
    _focusReceiptNext = false;
    if ((!hadFocus && !toReceipt) || typeof el.querySelector !== 'function') return;
    const target = (toReceipt && el.querySelector('.yearso-receipt')) || el.querySelector('#fillYearBtn');
    target?.focus?.();
}

/** The year card's own fill. @param {HTMLButtonElement} btn */
function _runFill(btn) {
    const ty = _lastArgs?.ty;
    if (!ty) return Promise.resolve();
    return runFillForYear({
        ty, button: btn,
        onReceipt: (lines) => {
            _receipt = { tyLabel: ty.label, lines };
            _focusReceiptNext = _focusIsFree();
        },
        onError: (lines) => {
            _receipt = { tyLabel: ty.label, lines };
            _focusReceiptNext = _focusIsFree();
            if (_lastArgs) renderYearCard(_lastArgs);
            _focusReceiptNext = false;
        },
        afterRefresh: () => { _focusReceiptNext = false; },
    });
}

/** The payslip on screen is filled LAST: written first, it changes under the form while the others are read, and a
 *  figure typed meanwhile is refused as "changed in another tab". @param {Period[]} ps */
const _onScreenLast = (ps) => { const on = viewedPeriod()?.num; return [...ps.filter(p => p.num !== on), ...ps.filter(p => p.num === on)]; };

/**
 * ONE FILL ENTRY: "fill this tax year's empty payslips from your calendar", for any card that offers it — this one, and
 * the Holiday Pay Premium card for the premium's own year. One `_filling` guard is shared by every caller, so two fills
 * never interleave. The calling card owns its receipt, its focus and its error path.
 * @param {{ ty: any, button?: HTMLButtonElement|null, onReceipt: (lines: string[]) => void,
 *   onError: (lines: string[]) => void, afterRefresh?: () => void }} o
 * @returns {Promise<void>}
 */
export async function runFillForYear({ ty, button = null, onReceipt, onError, afterRefresh = () => {} }) {
    const member = getLoggedMember();
    if (!member || !ty || _filling) return;
    _filling = true;
    if (button) {
        button.disabled = true;
        if (button.dataset) button.dataset.filling = '1';
        // A button with its own words' span (the premium card's) keeps its emoji.
        (button.querySelector?.('.fill-label') ?? button).textContent = 'Filling from your calendar…';
    }
    /** The payslips whose write the gate refused because the page had gone unread (paycalc-store.js). */
    const held = new Set(), began = viewedPeriod()?.num;
    try {
        const receipt = await fillYearFromCalendar({
            periods: _onScreenLast(periodsInTaxYear(ty, getPeriods())), member, now: londonNow(),
            deps: {
                timeoutMs: _fetchTimeoutMs,
                unsaved: (pNum) => !!_page?.unsaved(pNum),
                proRateFactor: getProRateFactor,
                priced: isPeriodPriced,     // never a payslip the page cannot price — the "Not entered yet" list's own test
                readSaved: readSavedPeriod,
                fetchOverrides: (p, name) => fetchOverridesForPeriod(p, name),
                suggest: (p) => getRosterSuggestion(p, member),
                // Verified: `lsSet` swallows a storage failure. BOTH halves must land or neither: hours saved without
                // the note of whose they are read as hand-entered, and would be ineligible for the retry. While anything is
                // unread the gate refuses it, and the receipt names those payslips with that reason.
                write: (pNum, data, snap) => {
                    if (unreadNow()) held.add(pNum);   // refused below; the receipt says why, not "this device"
                    return paySetBothVerified(periodKey(pNum), JSON.stringify(data), snapKey(pNum), JSON.stringify(snap));
                },
            },
        });
        _page?.wrote({ ...receipt, began });
        // The reset cancels a fetch the loop ABANDONED on its timeout; it also forgets every payslip's answer, so the
        // ON-SCREEN payslip's changes are fetched again before anything repaints.
        const cur = viewedPeriod();
        resetOverrides(cur && member.name ? 'checking' : 'base-only');
        if (cur && member.name && _page) {
            // Bounded like every fetch in the loop, or a silent connection leaves the receipt and the button waiting
            // for ever. No answer in time is base-only, and the reset cancels a late one.
            const answer = await answerWithin(_page.readCalendar().catch(() => { /* hint bar shows base-only */ }), _fetchTimeoutMs);
            if (answer === 'timeout') resetOverrides('base-only');
        }
        const isHeld = (/** @type {Period} */ p) => held.has(p.num);
        for (const list of [receipt.filled, receipt.unreached, receipt.checked, receipt.corrupt, receipt.unsaved, receipt.typed]) list.sort((a, b) => a.num - b.num);   // named in order
        const lines = fillYearReceipt({ ...receipt,
            unsaved: receipt.unsaved.filter(p => !isHeld(p)), held: receipt.unsaved.filter(isHeld) }, fdShort);
        _filling = false;        // before the coordinator's re-render, so the button it draws is live
        _release(button);
        onReceipt(lines);
        _afterFill?.(receipt);
        afterRefresh();
        updateRosterHint();
    } catch (err) {
        // THE CONTROL MUST COME BACK: success restores the button by re-rendering, so a throw must too (the caller's
        // onError re-renders). The loop writes period by period, so earlier periods may be genuinely filled: never
        // claim "nothing was changed".
        console.error('[PayCalc] Fill year failed', err);
        _filling = false;        // before the re-render, so the button it draws is live
        _release(button);
        onError(["Couldn’t finish filling from your calendar. "
            + 'Any payslips it did fill have been saved; the others are untouched. Try again.']);
    } finally {
        _filling = false;        // guards the path where nothing re-rendered
    }
}

/** Give a fill's button back: enabled, with its words restored by the next render. @param {HTMLButtonElement|null} b */
function _release(b) {
    if (!b) return;
    b.disabled = false;
    if (b.dataset) delete b.dataset.filling;
}
