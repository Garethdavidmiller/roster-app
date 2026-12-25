// @ts-check
/**
 * paycalc-card-inputs.js — what each control on the back-pay and Holiday Pay Premium cards re-runs.
 *
 * Owns only the listeners, not what they do (paycalc-backpay.js, paycalc-hpp.js, -hpp-card.js, -hpp-confirm.js). An HPP
 * control acts on its BLOCK's tax year (`hppBlockYear`). The two confirmed premiums commit on `change`, NEVER on
 * `input`. The write gate refuses every store while anything is unread (paycalc-store.js).
 */

import { applyHppMode, saveHppState, hppBlockYear } from './paycalc-hpp.js';
import { HPP_BLOCKS, setHppFillReceipt, toggleHppNext } from './paycalc-hpp-card.js';
import { readHppState } from './paycalc-hpp-reads.js';
import { yearBefore } from './paycalc-hpp-schedule.js';
import { commitHppActual } from './paycalc-hpp-confirm.js';
import { paintMoneyWarning, markMoneyKept, notKeptLine } from './paycalc-inputs.js';
import { runFillForYear } from './paycalc-year-card.js';
import { applyBpMode, runCalcBackPay, applyBpRisePct } from './paycalc-backpay.js';
import { wireBpYtdLink } from './paycalc-backpay-ledger.js';
import { toggleBpBreakdown } from './paycalc-disclosures.js';
import { commitYtdPayInPlace } from './paycalc-ytd-in-place.js';
import { setStatus } from './status-text.js';
import { updateYtdForTaxYear } from './paycalc-settings.js';
import { refreshYtdSrc } from './paycalc-ytd-card.js';
import { viewedPeriod } from './paycalc-periods.js';
import { taxYearForPeriod } from './paycalc-calc.js';

/** The back-pay card's inputs, its breakdown, its paid-in payslip and its opt-in tick. */
export function wireBackPayInputs() {
    // Old figures and "Pay rise %" re-derive New = Old × (1 + %) first.
    ['newRateInput','newLondon'].forEach(/** @param {string} id */ id => {
        /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('input', runCalcBackPay);
    });
    ['oldRate','oldLondon','bpRisePct'].forEach(/** @param {string} id */ id => {
        /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('input', applyBpRisePct);
    });
    document.getElementsByName('bpMode').forEach(/** @param {HTMLElement} r */ r =>
        r.addEventListener('change', () => { applyBpMode(); runCalcBackPay(); }));
    document.getElementById('bpManualAmt')?.addEventListener('input', runCalcBackPay);
    // Painted here: this card re-prices itself, not through calculate().
    for (const id of ['oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpManualAmt'])
        document.getElementById(id)?.addEventListener('input', () => paintMoneyWarning(id));

    /** @type {HTMLElement} */ (document.getElementById('bpBreakdownBtn')).addEventListener('click', toggleBpBreakdown);
    /** @type {HTMLElement} */ (document.getElementById('backPayPeriod')).addEventListener('change', runCalcBackPay);
    /** @type {HTMLElement} */ (document.getElementById('bpIncludeTick')).addEventListener('change', runCalcBackPay);
    wireBpYtdLink();
}

/** The Holiday Pay Premium card. ONE YEAR PER BLOCK: every control writes the year of ITS block, never the viewed
 *  payslip's: from a 2026/27 payslip the lead block is 2025/26's.
 *  @param {{ calculate: () => void }} deps  the page's price-and-paint pass */
export function wireHppInputs({ calculate }) {
    for (const block of /** @type {const} */ (['lead', 'next'])) {
        const ids = HPP_BLOCKS[block];
        const exact = /** @type {HTMLInputElement|null} */ (document.getElementById(ids.exactInput));
        // A refused CHOICE of source marks nothing: the figure in the box may be one that is stored.
        const save = (typed = false) => { const kept = saveHppState(hppBlockYear(block), block); if (exact && (kept || typed)) markMoneyKept(exact, kept); };
        document.getElementsByName(ids.radioName).forEach(/** @param {HTMLElement} r */ r => {
            r.addEventListener('change', () => { applyHppMode('', block); save(); calculate(); });
            // When the saved choice can't be read, the option wanted may be the one already ticked as the stand-in, and
            // a press on it fires no `change`. So a press counts as the choice, only then.
            r.addEventListener('click', () => {
                const ty = hppBlockYear(block);
                if (ty && readHppState(ty).damaged) { save(); calculate(); }
            });
        });
        // Only 'exact' types; 'ytd' reads the year's own pair, whose edits already re-run calculate().
        exact?.addEventListener('input', () => { save(true); calculate(); });
        _tryAgain(exact, () => { save(true); calculate(); });
        const fill = /** @type {HTMLButtonElement|null} */ (document.getElementById(ids.fillBtn));
        fill?.addEventListener('click', () => _fillBlock(block, fill, calculate));
        const ytdBox = /** @type {HTMLInputElement|null} */ (document.getElementById(ids.ytdInput));
        ytdBox?.addEventListener('keydown', (e) => {
            if (/** @type {KeyboardEvent} */ (e).key !== 'Enter') return;
            e.preventDefault();
            _commitYtdInPlace(block, calculate, true);
        });
        ytdBox?.addEventListener('change', () => _commitYtdInPlace(block, calculate, false));
        _tryAgain(ytdBox, () => _commitYtdInPlace(block, calculate, false), { enter: false });
    }
    document.getElementById('hppNextToggle')?.addEventListener('click', toggleHppNext);

    // On `change`, NEVER on `input`: commitHppActual says why. NO GUARD OF ITS OWN: while anything is unread its box
    // may be blank because its own read failed, and the write gate refuses the store or delete.
    const commitOnLeaving = (/** @type {string} */ id, /** @type {() => Parameters<typeof commitHppActual>[0]} */ yearOf, /** @type {() => void} */ then) => {
        const box = /** @type {HTMLInputElement} */ (document.getElementById(id));
        const commit = () => { markMoneyKept(box, commitHppActual(yearOf(), box.value)); then(); };
        box.addEventListener('change', commit);
        _tryAgain(box, commit);
    };
    commitOnLeaving('priorHppActualInput', () => hppBlockYear('lead'), calculate);
    // The premium already inside the lead year's Year to Date pay is the year BEFORE's, under that year's own key.
    commitOnLeaving('hppBeforeIn', () => { const lead = hppBlockYear('lead'); return lead && yearBefore(lead); },
        () => _afterTap(calculate));   // the card changes height: never under the tap that left the box
}

/**
 * A figure the device did not keep (`markMoneyKept`) is tried again on Enter, and on leaving its box ONCE IT HAS BEEN TYPED IN AGAIN: the same
 * figure typed again fires no `change`. NEVER for passing through: storage may hold a newer figure by now, from another tab.
 * @param {HTMLInputElement|null} box @param {() => void} commit @param {{ enter?: boolean }} [o] false: the box has an Enter of its own
 */
function _tryAgain(box, commit, { enter = true } = {}) {
    let typed = false;
    box?.addEventListener('input', () => { typed = true; });
    box?.addEventListener('change', () => { typed = false; });   // that saved it, or tried
    box?.addEventListener('focusout', () => { const due = typed && box.dataset.notKept; typed = false; if (due) commit(); });
    if (enter) box?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && box.dataset.notKept) commit(); });
}

/** The premium card's fill for its block's year (runFillForYear), its receipt on this card.
 *  @param {'lead'|'next'} block @param {HTMLButtonElement} button @param {() => void} calculate */
function _fillBlock(block, button, calculate) {
    const ty = hppBlockYear(block);
    if (!ty) return;
    const receipt = document.getElementById(HPP_BLOCKS[block].receipt);
    const land = (/** @type {string[]} */ lines) => setHppFillReceipt(ty.label, lines);
    // Focus moves to the receipt, so it is read out, only when it has nowhere else to be: on the button, on the body
    // (Safari never focuses a tapped button), or nowhere. A member who moved on keeps their place.
    const toReceipt = () => {
        const a = document.activeElement;
        if ((!a || a === document.body || a === button) && receipt && !receipt.hidden) receipt.focus();
    };
    runFillForYear({ ty, button, onReceipt: land,
        onError: (lines) => { land(lines); calculate(); toReceipt(); },
        afterRefresh: toReceipt });
}

/** What the rough source's box says when its figure was not saved. @param {string} y the block's year
 *  @returns {Record<string, string>} */
const ytdInPlaceWarn = (y) => ({
    invalid: '⚠ Type the Taxable Pay in pounds, for example 28,512.40.',
    'not-positive': `⚠ Type your ${y} Taxable Pay — it is more than £0.`,
    'not-kept': notKeptLine(),
    unread: `⚠ Not saved — your ${y} Year to Date figures couldn’t be read. Try again.`,
});

/** A tap in progress: pointerdown seen, its click not yet. */
let _tapping = false;
/** @type {(() => void)|null} */
let _queued = null;
/** Run `fn` once the tap that blurred the box has landed, never under it; otherwise on the next turn, when focus has
 *  settled. @param {() => void} fn */
function _afterTap(fn) {
    let done = false;
    const once = () => { if (!done) { done = true; _queued = null; fn(); } };
    if (!_tapping) { setTimeout(once, 0); return; }
    _queued = once;
    setTimeout(once, 1000);   // a press that never became a click (a drag, a long press) still repaints
}
if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', () => { _tapping = true; }, true);
    // Bubble phase: the tapped control's own click has run first.
    const landed = () => { _tapping = false; if (_queued) setTimeout(_queued, 0); };
    window.addEventListener('click', landed);
    window.addEventListener('pointercancel', landed, true);
}

/**
 * The rough source's box (owner decision): its block year's Taxable Pay, into that year's EMPTY Year to Date pair only,
 * stamped to the year's last payslip (paycalc-ytd-in-place.js). It commits on Enter and on `change`, NEVER on `input`:
 * after one keystroke the pair is no longer empty, so the rest of the figure would be refused. Then the box gives way
 * to a shorter line and the card below moves up:
 *  - ON ENTER, at once, and focus goes to that line, so a screen reader hears what was kept;
 *  - ON LEAVING THE BOX, only once the tap that left it has LANDED, so nothing moves under the finger, and focus stays
 *    where the member went, or on that control's replacement in the repainted line.
 * @param {'lead'|'next'} block @param {() => void} calculate @param {boolean} enter
 */
function _commitYtdInPlace(block, calculate, enter) {
    const ids = HPP_BLOCKS[block], ty = hppBlockYear(block);
    const box = /** @type {HTMLInputElement|null} */ (document.getElementById(ids.ytdInput));
    const warn = document.getElementById(ids.ytdWarn);
    if (!ty || !box) return;
    const res = box.value.trim() === '' ? null : commitYtdPayInPlace(ty, box.value);
    const line = !res || res === 'written' || res === 'not-empty' ? '' : ytdInPlaceWarn(ty.label)[res];
    const fault = res === 'invalid' || res === 'not-positive';
    markMoneyKept(box, !line || fault);
    if (warn) { setStatus(warn, line); warn.classList.toggle('show', !!line); warn.classList.toggle('is-fault', fault); }
    if (fault) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    if (res !== 'written' && res !== 'not-empty') return;
    // THE YEAR ON SCREEN: its Year to Date boxes load only as a payslip opens, so bring them up to the pair just
    // written, or the next Settings save writes their blank over it. AT THE WRITE, never in the repaint below, which
    // waits for the tap: a tap on a Settings control saves first.
    if (res === 'written' && taxYearForPeriod(viewedPeriod())?.label === ty.label && updateYtdForTaxYear(ty)) refreshYtdSrc(ty);
    const repaint = () => {
        const was = /** @type {HTMLElement|null} */ (document.activeElement);
        calculate();
        const line = document.getElementById(ids.ytdNeeds);
        if (enter) line?.focus();
        else if (was && !was.isConnected) (/** @type {HTMLElement|null} */ (line?.querySelector('a, button')) ?? line)?.focus();
    };
    if (enter) repaint(); else _afterTap(repaint);
}
