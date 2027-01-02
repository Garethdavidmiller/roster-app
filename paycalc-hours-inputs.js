// @ts-check
/**
 * paycalc-hours-inputs.js — what typing in, or leaving, one of the Hours card's own boxes does.
 *
 * LISTENER ORDER MATTERS: two on one box run in the order added here (Saturday's cap before the decimal split).
 * Owns the listeners on the hours pairs, the peer stepper, this payslip's two ticks and the adjustment box with its ±
 * sign. Not what a row holds, or what typing in it does to it (paycalc-hours-rows.js), saving or pricing (`autosave`, handed in), how a field is
 * stored (paycalc-form-data.js) or the Settings card's boxes (paycalc-settings-inputs.js).
 */

import { parseSmartFloat } from './number-utils.js';
import { PAYDAY_INTERVAL_DAYS } from './special-days.js';
import { viewedPeriod } from './paycalc-periods.js';
import { getEffectiveContr } from './paycalc-settings.js';
import { HM_PAIRS } from './paycalc-format.js';
import { wireIosTap } from './paycalc-inputs.js';
import { setStatus } from './status-text.js';
import { showPeerDays } from './paycalc-form-data.js';
import { capRow, enterBox, holdMinutes, leaveBox, previewSplit, rowHours, splitRow, typedInBox } from './paycalc-hours-rows.js';

/**
 * The adjustment's ± sign: the INTENDED sign, kept apart so the box can hold a plain amount. One per page start; the
 * coordinator sets `negative` when a payslip is loaded, merged or cleared.
 * @returns {{ negative: boolean, paint(): void }}
 */
export function createAdjSign() {
  return {
    negative: false,
    paint() {
      const btn = /** @type {HTMLElement} */ (document.getElementById('adjSignBtn'));
      btn.textContent = this.negative ? '−' : '+';
      btn.setAttribute('aria-label', this.negative ? 'Takes off pay — select to add instead' : 'Adds to pay — select to deduct instead');
      btn.classList.toggle('negative', this.negative);
    },
  };
}

/**
 * Saturday's cap, the contracted hours. It does not re-price: every caller follows it with `autosave()`.
 * CAPPED WHEN THE BOX IS LEFT, WARNED WHILE TYPING: per keystroke it would cap an edit passing through a larger number
 * ("32" to "36" reads 362). The pay maths caps the hours itself (`capHours`).
 * @param {{ typing?: boolean }} [opts]  `typing`: only warn
 * @returns {boolean} whether it REWROTE the boxes, the one case leaving the box must save
 */
function capSaturday({ typing = false } = {}) {
  const contr = getEffectiveContr(viewedPeriod());
  if (!(rowHours('sat') > contr)) { takeDownSatWarn(); return false; }
  const warn = document.getElementById('satWarn');
  if (warn) { setStatus(warn, typing ? `⚠ More than ${contr} hrs, your contracted maximum for this period — it is capped there when you leave the box` : `⚠ Capped at ${contr} hrs — your contracted maximum for this period`); warn.classList.add('show'); }
  if (typing) return false;
  capRow('sat', contr);
  return true;
}

/** The peer-training count, from 0 to every day a payslip covers: it can be any shift (owner, 1 Jan 2027; it stopped at 10). @param {number} delta @param {() => void} autosave */
function stepPeer(delta, autosave) {
  const el = /** @type {HTMLElement} */ (document.getElementById('peerVal'));
  showPeerDays(String(Math.max(0, Math.min(PAYDAY_INTERVAL_DAYS, +el.textContent + delta))));
  autosave();
}

/** Take Saturday's cap warning down: it is about the payslip that WAS on screen, so a load or a clear starts without
 *  it. ITS WORDS GO TOO: both boxes are described by it, and a screen reader reads a description that is hidden (1 Jan 2027). */
export function takeDownSatWarn() { const warn = document.getElementById('satWarn'); if (!warn) return; warn.classList.remove('show'); warn.textContent = ''; }

/** Wire the Hours card's rows and the peer stepper. @param {{ autosave: () => void }} deps */
export function wireHoursInputs({ autosave }) {
    // AN EDIT MAKES ITS WHOLE ROW THE MEMBER'S, in the CAPTURE phase: before the save and the pricing below ask whose it is. On 'input', so what the
    // calendar writes never trips it.
    const card = /** @type {HTMLElement|null} */ (document.getElementById('hoursCard')), idOf = (/** @type {Event} */ e) => /** @type {HTMLElement} */ (e.target).id;
    card?.addEventListener('input', e => typedInBox(idOf(e)), true);
    card?.addEventListener('focusin', e => enterBox(idOf(e)));
    card?.addEventListener('focusout', leaveBox);

    const on = (/** @type {string} */ id, /** @type {string} */ event, /** @type {() => void} */ act) => /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener(event, act);
    for (const { cat, hId, mId } of HM_PAIRS) {
      // Saturday: warned as typed, capped when either box is left (`capSaturday`).
      const warn = () => { if (cat === 'sat') capSaturday({ typing: true }); };
      on(hId, 'input', () => { warn(); autosave(); previewSplit(cat); });
      on(mId, 'input', () => { holdMinutes(cat); warn(); autosave(); });
      // SAVED ON LEAVING ONLY WHEN THAT REWROTE THE ROW: a save on every blur would also save the display-only gold figures of a box merely tapped and
      // left (invariant 11).
      if (cat === 'sat') for (const id of [hId, mId]) on(id, 'blur', () => { if (capSaturday()) autosave(); });
      on(hId, 'blur', () => { if (splitRow(cat)) autosave(); });
    }

    // Through wireIosTap, like the period arrows: the field in hand commits first.
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('peerMinus')), () => stepPeer(-1, autosave), { releaseFocus: true });
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('peerPlus')),  () => stepPeer(1, autosave), { releaseFocus: true });
}

/**
 * Wire this payslip's two ticks, and the adjustment with its ± sign.
 * @param {{ autosave: () => void, adj: { negative: boolean, paint(): void } }} deps `adj` is the page's `createAdjSign()`
 */
export function wirePayslipExtras({ autosave, adj }) {
    /** @type {HTMLElement} */ (document.getElementById('slSkipCheck')).addEventListener('change', autosave);
    document.getElementById('noSpecialCheck')?.addEventListener('change', autosave);
    /** @type {HTMLElement} */ (document.getElementById('otherAdj')).addEventListener('input', () => {
      // A typed negative sets the sign flag; the field keeps the absolute value.
      const _adjEl = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
      const raw = _adjEl.value;
      const v   = parseSmartFloat(raw);
      if (v < 0) {
        adj.negative = true;
        // String, NOT toFixed: '1.00' leaves the caret after '.00', so typing "-150" would build '1.0050'.
        _adjEl.value = String(Math.abs(v));
      }
      // Positive: leave adj.negative alone, as the ± button is authoritative.
      adj.paint();
      autosave();
    });
    // Through wireIosTap: with the field focused, iOS cancels the click.
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('adjSignBtn')), () => {
      adj.negative = !adj.negative;
      const input = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
      const val   = parseSmartFloat(input.value);
      // At zero the button marks intent only, so the next number typed shows as negative: nothing is entered yet, and a
      // save would keep the calendar's figures as if it were (paycalc.md invariant 11).
      if (val !== 0) input.value = Math.abs(val).toFixed(2);
      adj.paint();
      if (val !== 0) autosave();
    });
}
