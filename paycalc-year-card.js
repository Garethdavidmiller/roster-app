// @ts-check
/**
 * paycalc-year-card.js — the "This tax year so far" sidebar card, and the fill-the-year control beside its
 * "Not entered yet" line.
 *
 * The RENDER half is `renderYearCard` (the per-payslip sum and the rough projection). Around it:
 *
 *  - ONE QUIET LINE says how much of the year is in: "2 of 10 paid payslips
 *    entered. Not entered yet: 10 Apr, 3 Jul … and 4 more. Fill these from your calendar" — the count,
 *    the payslips NAMED (a count alone is a status, the dates make it actionable) and the act,
 *    as words that act at the end of the line. Never an amber count pill and a full-width button,
 *    which greet a returning member as "your estimate is incomplete" when
 *    the take-home is whole without them: they feed only these totals, the premium and back pay.
 *  - THE BUTTON names what it fixes and acts in place. No confirm — it cannot overwrite anything
 *    (paycalc-fill-year.js rule 1) — and a receipt afterwards, because a bulk action's follow-up
 *    question is always "which ones?".
 *  - THE FROM-ZERO STATE. With nothing entered but paid periods waiting, a slim variant renders —
 *    the head and the line, no totals — rather than hiding the button from exactly the member the
 *    bulk fill helps most.
 *  - THE POST-FILL ORDER: reset the suggestion module (so a fetch the loop abandoned on its timeout
 *    writes nothing) and re-fetch the ON-SCREEN period's recorded changes, which the reset forgot;
 *    hand the receipt to the coordinator (which reloads the visible form if it was one of the filled ones, then
 *    recalculates — re-rendering this block WITH the receipt), then refresh the hint bar.
 *
 * The RULES all live in paycalc-fill-year.js (pure, tested); this module renders and sequences.
 */

import { computeYearSoFar } from './paycalc-year-summary.js';
import { getPeriods, viewedPeriod, CONFIG } from './paycalc-periods.js';
import { periodsInTaxYear, hppPaidInTaxYear } from './paycalc-hpp-schedule.js';
import { readPayslipHpp } from './paycalc-hpp-reads.js';
import { getLoggedMember, getProRateFactor, isPeriodPriced } from './paycalc-settings.js';
import { readSavedPeriod, periodKey } from './paycalc-migrations.js';
import { getRosterSuggestion, fetchOverridesForPeriod, resetOverrides } from './paycalc-roster-suggestions.js';
import { snapKey, updateRosterHint } from './paycalc-roster-hint.js';
import { fillYearFromCalendar, fillYearReceipt, answerWithin, FETCH_TIMEOUT_MS } from './paycalc-fill-year.js';
import { fmt, fdList, fdShort } from './paycalc-format.js';
import { skippedAdvice } from './paycalc-unread.js';
import { paySetBothVerified, unreadNow } from './paycalc-store.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

/** @type {{ tyLabel: string, lines: string[] }|null} last fill's receipt: shown under ITS tax year only, and kept for
 *  the visit — it is still true of that year, so it comes back with it (paycalc-year-card.test.mjs) */
let _receipt = null;
/** @type {any} the args of the last render, so the fill handler acts on what is on screen */
let _lastArgs = null;
/** @type {((r: any) => void)|null} */
let _afterFill = null;
let _filling = false;
/** How long any one fetch may hold the fill — the loop's and the re-fetch after it alike. */
let _fetchTimeoutMs = FETCH_TIMEOUT_MS;

/**
 * Wire the card once (delegated — the render replaces the block's children on every calculate).
 * @param {{ afterFill: (r: any) => void, fetchTimeoutMs?: number }} cfg  coordinator hook: reload
 *   the visible form if it was filled, then recalculate (which re-renders this block, receipt
 *   included). `fetchTimeoutMs` is for tests; the page takes the fill's own limit.
 */
export function initYearCard({ afterFill, fetchTimeoutMs }) {
    _afterFill = afterFill;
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
    // The HPP landing INSIDE this tax year is the PRIOR year's premium — a year's HPP is paid the January
    // AFTER it ends — so it is the one the January payslip in THIS window carries, read by the result card's
    // own reader (`readPayslipHpp`), CHECKED: a refused read is said, never priced as "no premium"
    // (paycalc-unread.js rule 1).
    const _ysHpp = hppPaidInTaxYear(ty, getPeriods(), CONFIG.TAX_YEARS);
    const _ysHppRead = _ysHpp ? readPayslipHpp(_ysHpp.payslip) : null;
    const hppUnread = !!_ysHppRead && !_ysHppRead.ok;
    const hppLump = (_ysHppRead?.ok && _ysHppRead.included && _ysHppRead.amount > 0) ? { amount: _ysHppRead.amount } : null;
    const y = computeYearSoFar(ty, { taxCode, plan, pgLoan, slPaidOffFromP, bpLump, hppLump });

    // While a fill runs, a recalculation still rebuilds this block, so the button keeps saying what it is
    // doing rather than reappearing enabled-looking and ignoring taps. While the page is UNREAD it is drawn
    // locked, as paycalc-unread.js → paintUnread locks the one it finds — marked, so a read that works
    // releases it; a block rebuilt then (a fill's own error path) must not draw a live button whose every
    // write the gate refuses.
    const lockAttr = _filling ? ' disabled' : unreadNow() ? ' disabled data-unread-lock="1"' : '';
    const fillControl = y.missing.length
        ? ` <button type="button" id="fillYearBtn" class="yearso-act"${lockAttr}>`
          + (_filling ? 'Filling from your calendar…' : 'Fill these from your calendar')
          + '</button>'
        : '';
    // tabindex="-1": focus can be MOVED to the receipt after a fill (see _restoreFocus), never tabbed to.
    const receiptHtml = (_receipt && _receipt.tyLabel === ty.label)
        ? `<div class="yearso-receipt" role="status" tabindex="-1">${_receipt.lines.map(l => `<div>${l}</div>`).join('')}</div>`
        : '';
    const plural = (/** @type {number} */ n) => (n > 1 ? 's' : '');
    const hadFocus = _focusHeld(el);
    // THE QUIET LINE: what is in, what is not, and the act that fills it — never a £, so the totals
    // above it are exactly the figures they were.
    const line = `<div class="yearso-proj yearso-line">${y.entered} of ${y.paid} paid payslip${y.paid !== 1 ? 's' : ''} entered.`
        // A date never breaks across a line ("8 / May" at 375px): the space inside each is a no-break one.
        + (y.missing.length ? ` Not entered yet: ${fdList(y.missing).replace(/(\d) /g, '$1\u00a0')}.` : '') + fillControl + '</div>';

    // FROM-ZERO: nothing READABLE entered — but paid periods are waiting. A slim variant renders instead of
    // the totals rather than hiding the one control that fixes the emptiness. A year holding only UNREADABLE
    // payslips lands here too, rather than drawing "≈ £0.00" rows and a £0.00 projection about pay nobody
    // could read.
    if (!y.entered) {
        if (!y.missing.length && !receiptHtml && !y.skipped) { el.hidden = true; el.innerHTML = ''; return; }
        el.hidden = false;
        el.innerHTML =
            '<div class="yearso-head">This tax year so far</div>' + line +
            (y.skipped ? `<div class="yearso-proj pay-skip-warn">⚠️ Couldn’t read ${y.skipped} saved payslip${plural(y.skipped)}, so there is nothing to total yet — ${skippedAdvice({ unread: y.unread, damaged: y.skipped - y.unread })}.</div>` : '') +
            receiptHtml;
        _restoreFocus(el, hadFocus);
        return;
    }
    el.hidden = false;
    // `data-row` is each total's ROLE, never its words (paycalc-breakdown.js's header says what reads it).
    const row = /** @param {string} lbl @param {number} val @param {string} key */ (lbl, val, key) =>
        `<div class="yearso-row" data-row="${key}"><span class="lbl">${lbl}</span><span class="val">≈ ${fmt(val)}</span></div>`;
    el.innerHTML =
        '<div class="yearso-head">This tax year so far</div>' +
        // Said because the Year to Date card beside it asks for "Taxable Pay" and "Tax Paid": these are
        // this calculator's own sums, and copying them there would feed the estimate back to itself.
        `<div class="yearso-proj">Added up from what you’ve entered here — not the figures printed on your payslip.</div>` +
        row('Taxable Pay', y.taxable, 'yso-taxable') + row('Income Tax', y.tax, 'yso-tax') + row('National Insurance', y.ni, 'yso-ni') +
        (y.sl > 0 ? row('Student Loan', y.sl, 'yso-sl') : '') +
        row('Take-home', y.net, 'yso-net') +
        // Paid-but-empty payslips are NAMED so "N of M" is actionable.
        line +
        // The projection is deliberately labelled rough — it assumes the rest of the year looks
        // like the entered payslips (premiums vary period to period). With every payslip of the year
        // entered there is no "rest", and it only repeated the take-home above it (paycalc-year-card.test.mjs).
        (y.entered < y.employed
            ? `<div class="yearso-proj" data-row="yso-projected">If the rest of ${ty.label} looks similar: take-home ≈ <strong>${fmt(y.projectedNet)}</strong> for the year (rough — based on your entered payslips).</div>`
            : '') +
        (y.skipped ? `<div class="yearso-proj pay-skip-warn">⚠️ Couldn’t read ${y.skipped} saved payslip${plural(y.skipped)}, so these totals may be too low.</div>` : '') +
        (hppUnread ? '<div class="yearso-proj pay-skip-warn">⚠️ Couldn’t read your January payslip’s Holiday Pay Premium, so these figures may leave it out.</div>' : '') +
        // Payslips under a role with no rates are in none of the figures (pay-audience.js) — said, not hidden.
        // The count stands alone: "leave out 4 2026/27 payslips" read as two numbers side by side, and the
        // whole block is about the one tax year on screen already ("This tax year so far").
        (y.unpriced ? `<div class="yearso-proj">These figures leave out ${y.unpriced} payslip${plural(y.unpriced)} worked in a grade this calculator has no rates for.</div>` : '') +
        receiptHtml;
    _restoreFocus(el, hadFocus);
}

/** Set at the end of a fill whose focus is free (see _focusIsFree), so the render that brings the
 *  receipt focuses it. */
let _focusReceiptNext = false;

/** Was focus inside the block a rebuild is about to replace? @param {any} el */
function _focusInside(el) {
    const a = typeof document !== 'undefined' ? document.activeElement : null;
    return !!(a && el && typeof el.contains === 'function' && el.contains(a));
}

/**
 * Which of the block's controls a rebuild is about to take focus from: the receipt, or another
 * (the button) — or null when focus is outside the block. @param {any} el
 * @returns {'receipt'|'other'|null}
 */
function _focusHeld(el) {
    if (!_focusInside(el)) return null;
    return typeof el.querySelector === 'function' && el.querySelector('.yearso-receipt') === document.activeElement
        ? 'receipt' : 'other';
}

/**
 * May the end of a fill move focus to its receipt? Only when focus has nowhere else to be: on the
 * page body (the button it started on was disabled, or rebuilt away) or still in this block. A member
 * who went on to another field while the fill ran keeps their place.
 */
function _focusIsFree() {
    if (typeof document === 'undefined') return false;
    const a = document.activeElement;
    return !a || a === document.body || _focusInside(document.getElementById('ytdYearSoFar'));
}

/**
 * FOCUS SURVIVES THE REBUILD. The block is rebuilt with innerHTML on every recalculation, and a focused
 * button that leaves the page drops focus to the body. Focus goes back to the button; at the end of a fill,
 * to the receipt instead — its words are then read out, where a status region inserted already filled is
 * often not announced. Not only after a keyboard start: Safari does not focus a tapped button, so a screen
 * reader on an iPhone would be missed. A receipt that has focus KEEPS it through the rebuilds after the first
 * (re-pricing the back-pay lump recalculates, then the coordinator again).
 * @param {any} el @param {'receipt'|'other'|null} hadFocus  what `_focusHeld` saw before the rebuild
 */
function _restoreFocus(el, hadFocus) {
    const toReceipt = _focusReceiptNext || hadFocus === 'receipt';
    _focusReceiptNext = false;
    if ((!hadFocus && !toReceipt) || typeof el.querySelector !== 'function') return;
    const target = (toReceipt && el.querySelector('.yearso-receipt')) || el.querySelector('#fillYearBtn');
    target?.focus?.();
}

/** The year card's own fill: its receipt is kept for the block's next render, and focus may move to it. @param {HTMLButtonElement} btn */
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

/** The payslip on screen is filled LAST: written first, it sat changed under the form while the others were read, and a
 *  figure typed in those seconds was refused as "changed in another tab". @param {Period[]} ps */
const _onScreenLast = (ps) => { const on = viewedPeriod()?.num; return [...ps.filter(p => p.num !== on), ...ps.filter(p => p.num === on)]; };

/**
 * ONE FILL ENTRY: "fill this tax year's empty payslips from your calendar", for any card that
 * offers it — the year so far beside its "Not entered yet" line, and the Holiday Pay Premium card under its
 * payslips source, for the premium's own year (which may not be the year on screen). It keeps the rules the
 * year card's fill always had: one `_filling` guard shared by every caller, so two fills never interleave;
 * the recorded-changes reset and the re-fetch of the payslip ON SCREEN afterwards; and the coordinator's hook,
 * which reloads the visible form if it was filled and recalculates. The calling card owns its receipt, its
 * focus and its error path (`onReceipt`, `onError`), each handed the receipt's lines.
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
        // A button with its own words' span (the premium card's) keeps its emoji; the year card's is rebuilt anyway.
        (button.querySelector?.('.fill-label') ?? button).textContent = 'Filling from your calendar…';
    }
    /** The payslips whose write the gate refused because the page had gone unread (paycalc-store.js). */
    const held = new Set();
    try {
        const receipt = await fillYearFromCalendar({
            periods: _onScreenLast(periodsInTaxYear(ty, getPeriods())), member, now: new Date(),
            deps: {
                timeoutMs: _fetchTimeoutMs,
                proRateFactor: getProRateFactor,
                priced: isPeriodPriced,     // never a payslip the page cannot price — the "Not entered yet" list's own test
                readSaved: readSavedPeriod,
                fetchOverrides: (p, name) => fetchOverridesForPeriod(p, name),
                suggest: (p) => getRosterSuggestion(p, member),
                // Verified, not fire-and-forget: `lsSet` swallows a storage failure, so an unverified bulk
                // write can report "Filled 5" having saved three. BOTH halves must land, FAILURE-ATOMIC: a
                // period whose hours saved but whose gold roster snapshot did not reads as hand-entered —
                // rule 4 lost at the last step, and ineligible for the retry the message invites — so the
                // period write is rolled back to whatever was there before. Through the write gate
                // (paycalc-store.js): while anything is unread it is refused, and the receipt names those
                // payslips with that reason.
                write: (pNum, data, snap) => {
                    if (unreadNow()) held.add(pNum);   // refused below; the receipt says why, not "this device"
                    return paySetBothVerified(periodKey(pNum), JSON.stringify(data), snapKey(pNum), JSON.stringify(snap));
                },
            },
        });
        // The reset bumps the fetch token, so a fetch the loop ABANDONED on its timeout returns
        // 'cancelled' and writes nothing; it also forgets every payslip's answer — so the ON-SCREEN
        // payslip's changes are fetched again before anything repaints from them.
        const cur = viewedPeriod();
        resetOverrides(cur && member.name ? 'checking' : 'base-only');
        if (cur && member.name) {
            // Bounded like every fetch in the loop: unbounded, a connection that stopped answering left the
            // receipt, the coordinator's reload and the button waiting for ever. No answer in time is
            // base-only — the badge is the truth — and the reset cancels a late answer.
            let answer = 'base-only';
            try { answer = await answerWithin(fetchOverridesForPeriod(cur, member.name), _fetchTimeoutMs); } catch { /* hint bar shows base-only */ }
            if (answer === 'timeout') resetOverrides('base-only');
        }
        const isHeld = (/** @type {Period} */ p) => held.has(p.num);
        for (const list of [receipt.filled, receipt.unreached, receipt.checked, receipt.corrupt, receipt.unsaved]) list.sort((a, b) => a.num - b.num);   // named in order
        const lines = fillYearReceipt({ ...receipt,
            unsaved: receipt.unsaved.filter(p => !isHeld(p)), held: receipt.unsaved.filter(isHeld) }, fdShort);
        _filling = false;        // before the coordinator's re-render, so the button it draws is live
        _release(button);
        onReceipt(lines);
        _afterFill?.(receipt);   // coordinator reloads the visible form if filled, then recalculates
        afterRefresh();
        updateRosterHint();
    } catch (err) {
        // A CONTROL THAT NEVER COMES BACK. Everything above restores the year card's button by REPLACING it —
        // `_afterFill` recalculates, re-rendering the block — so the failure path had none:
        // `fillYearFromCalendar` wraps only `fetchOverrides`, and a throw from `suggest`, `readSaved` or
        // `write` left a permanently disabled "Filling from your calendar…" with nothing said.
        //
        // The caller re-renders, which is the restore AND the message: the missing list comes back ACCURATE,
        // which the wording leans on. The loop writes period by period, so a throw part-way leaves earlier
        // periods genuinely filled; claiming "nothing was changed" would be false exactly when it matters. Same
        // rule as the range writer's `partialCommit`: a failure may never claim it did not happen.
        console.error('[PayCalc] Fill year failed', err);
        _filling = false;        // before the re-render, so the button it draws is live
        _release(button);
        onError(["Couldn’t finish filling from your calendar. "
            + 'Any payslips it did fill have been saved; the others are untouched. Try again.']);
    } finally {
        _filling = false;        // the re-render replaced the button; this guards the no-render error path
    }
}

/** Give a fill's button back: enabled, with its words restored by the next render. @param {HTMLButtonElement|null} b */
function _release(b) {
    if (!b) return;
    b.disabled = false;
    if (b.dataset) delete b.dataset.filling;
}
