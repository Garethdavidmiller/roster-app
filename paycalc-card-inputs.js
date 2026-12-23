// @ts-check
/**
 * paycalc-card-inputs.js — what each control on the Pay Calculator's two occasional money cards re-runs: back
 * pay, and the Holiday Pay Premium, as `wireYtdCard` and `wireBannerTicks` wire theirs beside their own
 * cards.
 *
 * Owns: the listeners. A back-pay rate, amount source, manual amount, paid-in payslip or tick re-prices the
 * lump (`runCalcBackPay`); an old rate or "Pay rise %" re-derives the new rate first (`applyBpRisePct`). An
 * HPP amount source, typed figure, fill or rough-source Taxable Pay acts on its BLOCK's tax year (`hppBlockYear`), then re-prices; the
 * lead year's confirmed premium, and the one already inside its Year to Date pay, commit on `change`, NEVER on `input`.
 * Does NOT own: what any of them does — the back-pay card's state and pricing (paycalc-backpay.js), the
 * premium's figures, blocks and storage (paycalc-hpp.js, paycalc-hpp-card.js, paycalc-hpp-confirm.js) — nor the cards' collapse, the page's
 * pass (`calculate`, handed in) or the write gate, which refuses every store while anything is unread
 * (paycalc-store.js).
 * Edit here for: which control re-runs what. The cards' journeys are e2e/paycalc-backpay.spec.js's and
 * e2e/paycalc-cards.spec.js's.
 */

import { applyHppMode, saveHppState, hppBlockYear } from './paycalc-hpp.js';
import { HPP_BLOCKS, setHppFillReceipt, toggleHppNext } from './paycalc-hpp-card.js';
import { readHppState } from './paycalc-hpp-reads.js';
import { yearBefore } from './paycalc-hpp-schedule.js';
import { commitHppActual } from './paycalc-hpp-confirm.js';
import { paintMoneyWarning } from './paycalc-inputs.js';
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
import { unreadNow } from './paycalc-store.js';
import { notSavedWhileUnread } from './paycalc-unread.js';

/** The back-pay card's inputs, its breakdown, its paid-in payslip and its opt-in tick. */
export function wireBackPayInputs() {
    // Back-pay inputs. New fields recalc; Old fields + "Pay rise %" re-derive New = Old × (1 + %) first.
    ['newRateInput','newLondon'].forEach(/** @param {string} id */ id => {
        /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('input', runCalcBackPay);
    });
    ['oldRate','oldLondon','bpRisePct'].forEach(/** @param {string} id */ id => {
        /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('input', applyBpRisePct);
    });
    // Amount-source toggle + manual amount.
    document.getElementsByName('bpMode').forEach(/** @param {HTMLElement} r */ r =>
        r.addEventListener('change', () => { applyBpMode(); runCalcBackPay(); }));
    document.getElementById('bpManualAmt')?.addEventListener('input', runCalcBackPay);
    // Its money boxes say "needs a number" as they are typed: the card re-prices itself, not through calculate().
    for (const id of ['oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpManualAmt'])
        document.getElementById(id)?.addEventListener('input', () => paintMoneyWarning(id));

    // The back-pay breakdown, its paid-in payslip and its opt-in tick
    /** @type {HTMLElement} */ (document.getElementById('bpBreakdownBtn')).addEventListener('click', toggleBpBreakdown);
    /** @type {HTMLElement} */ (document.getElementById('backPayPeriod')).addEventListener('change', runCalcBackPay);
    /** @type {HTMLElement} */ (document.getElementById('bpIncludeTick')).addEventListener('change', runCalcBackPay);
    wireBpYtdLink();   // the tax sentence's "Year to Date ›", on the payslip that carries the lump
}

/** The Holiday Pay Premium card: each block's amount source, typed figure and fill, the "one after" toggle, and the
 *  lead year's confirmed premium. ONE YEAR PER BLOCK: every control writes the year of ITS block
 *  (`hppBlockYear`), never the viewed payslip's year — from a 2026/27 payslip the lead block is 2025/26's.
 *  @param {{ calculate: () => void }} deps  the page's price-and-paint pass */
export function wireHppInputs({ calculate }) {
    for (const block of /** @type {const} */ (['lead', 'next'])) {
        const ids = HPP_BLOCKS[block];
        const save = () => saveHppState(hppBlockYear(block), block);
        document.getElementsByName(ids.radioName).forEach(/** @param {HTMLElement} r */ r => {
            r.addEventListener('change', () => { applyHppMode('', block); save(); calculate(); });
            // "Choose an option below", when the saved choice can't be read: the option wanted may be the one already
            // ticked as the stand-in, and a press on it fires no `change`. So a press counts as the choice, only then.
            r.addEventListener('click', () => {
                const ty = hppBlockYear(block);
                if (ty && readHppState(ty).damaged) { save(); calculate(); }
            });
        });
        // 'ytd' reads the year's own Year to Date pair, whose edits already re-run calculate(). Only 'exact' types.
        document.getElementById(ids.exactInput)?.addEventListener('input', () => { save(); calculate(); });
        const fill = /** @type {HTMLButtonElement|null} */ (document.getElementById(ids.fillBtn));
        fill?.addEventListener('click', () => _fillBlock(block, fill, calculate));
        const ytdBox = document.getElementById(ids.ytdInput);
        ytdBox?.addEventListener('keydown', (e) => {
            if (/** @type {KeyboardEvent} */ (e).key !== 'Enter') return;
            e.preventDefault();
            _commitYtdInPlace(block, calculate, true);
        });
        ytdBox?.addEventListener('change', () => _commitYtdInPlace(block, calculate, false));
    }
    document.getElementById('hppNextToggle')?.addEventListener('click', toggleHppNext);

    // The lead year's confirmed premium commits on `change` (leaving the field), NEVER on `input`:
    // commitHppActual (paycalc-hpp-confirm.js) says what per-keystroke commits did to a confirmed figure.
    // NO GUARD OF ITS OWN: while anything is unread its box may be blank because its own read failed, and
    // the write gate refuses the store or delete (paycalc-store.js); calculate() then locks the box again.
    /** @type {HTMLElement} */ (document.getElementById('priorHppActualInput')).addEventListener('change', () => {
        commitHppActual(hppBlockYear('lead'), /** @type {HTMLInputElement} */ (document.getElementById('priorHppActualInput')).value);
        calculate();   // the January take-home, banner, chips, rows and year block read the stored figure
    });
    // The premium already inside the lead year's Year to Date pay is the year BEFORE's, kept under that year's own key.
    /** @type {HTMLElement} */ (document.getElementById('hppBeforeIn')).addEventListener('change', () => {
        const lead = hppBlockYear('lead');
        commitHppActual(lead && yearBefore(lead), /** @type {HTMLInputElement} */ (document.getElementById('hppBeforeIn')).value);
        _afterTap(calculate);   // its hint and the tile change height: never under the tap that left the box
    });
}

/** The premium card's fill, for its block's year: the one fill entry (runFillForYear), its receipt on this card,
 *  and focus moved to the receipt when it was on the button, so its words are read out.
 *  @param {'lead'|'next'} block @param {HTMLButtonElement} button @param {() => void} calculate */
function _fillBlock(block, button, calculate) {
    const ty = hppBlockYear(block);
    if (!ty) return;
    const receipt = document.getElementById(HPP_BLOCKS[block].receipt);
    const land = (/** @type {string[]} */ lines) => setHppFillReceipt(ty.label, lines);
    // Focus moves to the receipt at the END of the fill, and only when it has nowhere else to be — still on the
    // button, on the page body (Safari never focuses a tapped button), or nowhere — as the year card's fill decides
    // (`_focusIsFree`). A member who went on to another field while the fill ran keeps their place.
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
    'not-kept': '⚠ Not saved — this device didn’t keep it. Try again.',
    unread: `⚠ Not saved — your ${y} Year to Date figures couldn’t be read. Try again.`,
});

/** A tap in progress (pointerdown seen, its click not yet): the box's repaint waits for it (`_afterTap`). */
let _tapping = false;
/** @type {(() => void)|null} */
let _queued = null;
/** Run `fn` once the tap that blurred the box has landed — never under it — or on the next turn otherwise, when focus
 *  has settled wherever Tab took it. @param {() => void} fn */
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
 * The rough source's box (owner decision): its block year's Taxable Pay, into that year's EMPTY Year to Date pair
 * only, stamped to the year's last payslip (paycalc-ytd-in-place.js). It commits on Enter and on `change` (leaving
 * the box), NEVER on `input`: after one keystroke the pair is no longer empty, so the rest of the figure would be
 * refused. Once written the box gives way to what the pair holds — a shorter line, so the card below moves up:
 *  - ON ENTER, at once, and focus goes to that line, so a screen reader hears what was kept;
 *  - ON LEAVING THE BOX, only once focus has settled and any tap that left it has LANDED (`_afterTap`), so the tap is
 *    never moved out from under the finger, and focus stays on the control the member went to — or, where that
 *    control was in the repainted line itself, on its replacement there.
 * @param {'lead'|'next'} block @param {() => void} calculate @param {boolean} enter
 */
function _commitYtdInPlace(block, calculate, enter) {
    const ids = HPP_BLOCKS[block], ty = hppBlockYear(block);
    const box = /** @type {HTMLInputElement|null} */ (document.getElementById(ids.ytdInput));
    const warn = document.getElementById(ids.ytdWarn);
    if (!ty || !box) return;
    const res = box.value.trim() === '' ? null : commitYtdPayInPlace(ty, box.value);
    const held = res === 'not-kept' ? unreadNow() : null;
    const line = !res || res === 'written' || res === 'not-empty' ? '' : held ? notSavedWhileUnread(held) : ytdInPlaceWarn(ty.label)[res];
    if (warn) { setStatus(warn, line); warn.classList.toggle('show', !!line); }
    if (res === 'invalid' || res === 'not-positive') box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    if (res !== 'written' && res !== 'not-empty') return;
    // THE YEAR ON SCREEN: its Year to Date card's boxes and picker are loaded only as a payslip opens, so they are
    // brought up to the pair just written — left blank, the next Settings save would write that blank over it. AT
    // THE WRITE, never in the repaint below: that waits for the tap that left the box, and a tap on a Settings
    // control saves first. Filling two boxes moves nothing under the finger.
    if (res === 'written' && taxYearForPeriod(viewedPeriod())?.label === ty.label && updateYtdForTaxYear(ty)) refreshYtdSrc(ty);
    const repaint = () => {
        const was = /** @type {HTMLElement|null} */ (document.activeElement);
        calculate();   // the year's figure, its tile and this block's wrap read the pair (and clear the box)
        const line = document.getElementById(ids.ytdNeeds);
        if (enter) line?.focus();
        else if (was && !was.isConnected) (/** @type {HTMLElement|null} */ (line?.querySelector('a, button')) ?? line)?.focus();
    };
    if (enter) repaint(); else _afterTap(repaint);
}
