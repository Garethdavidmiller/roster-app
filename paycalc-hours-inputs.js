// @ts-check
/**
 * paycalc-hours-inputs.js — what typing in, or leaving, one of the Hours card's own boxes does. Out of
 * paycalc-app.js's init() on 22 Dec 2026, whole: the listeners are added in the order they were, so two on one box
 * still run in the order they did (Saturday's cap before the decimal split when its hours box is left).
 *
 * Owns: the listeners on the hours pairs — the minute clamp, Saturday's contracted cap (`onHhMm`), the decimal split
 *   when an hours box is left (`autoDecimalHours`), and "this pair is the member's now" (the gold highlight comes
 *   off both boxes) — the peer-training stepper, this payslip's two ticks, and the adjustment box with its ± sign
 *   (`createAdjSign`, whose state the coordinator holds because loading and clearing a payslip set it).
 * Does NOT own: saving or pricing (`autosave`, handed in), reading a box (paycalc-inputs.js), how a field is stored
 *   (paycalc-form-data.js), the calendar's figures (paycalc-roster-hint.js) or the Settings card's boxes
 *   (paycalc-settings-inputs.js).
 * Edit here for: what a keystroke in the Hours card re-runs. Its journeys are e2e/paycalc-hours-entry.spec.js's.
 */

import { parseSmartFloat } from './number-utils.js';
import { viewedPeriod } from './paycalc-periods.js';
import { getEffectiveContr } from './paycalc-settings.js';
import { minutesFieldText, HM_PAIRS } from './paycalc-format.js';
import { hhmmDec, clampMins, _decHintEl, decPreview, wireIosTap, hoursTextToHM } from './paycalc-inputs.js';
import { setStatus } from './status-text.js';

/**
 * The adjustment's ± sign: the INTENDED sign, kept apart from the box's value, so the box can hold a plain amount.
 * One per page start (paycalc-app.js's init), which sets `negative` when a payslip is loaded, merged or cleared.
 * @returns {{ negative: boolean, paint(): void }} `paint` draws the ± button from `negative`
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

/** "7.5" (or "7,5", "7:30") splits into 7 hrs 30 mins on blur rather than truncating to 7.
 *  @param {string} hId @param {string} mId @param {() => void} autosave the page's save-and-price */
function autoDecimalHours(hId, mId, autosave) {
  const box = /** @type {HTMLInputElement} */ (document.getElementById(hId));
  const hm = hoursTextToHM(box.value);   // paycalc-inputs.js
  if (!hm) {
    // A separator left with nothing after it ("8.") is whole hours beside the minutes box as it stands: that is what
    // was priced and stored (`hoursTextToHM` says why), so the box is tidied to say it. Nothing more to save.
    const whole = /^\s*(\d+)[.,:]\s*$/.exec(box.value);
    if (whole) box.value = whole[1];
    return;
  }
  /** @type {HTMLInputElement} */ (document.getElementById(hId)).value = String(hm.h);
  /** @type {HTMLInputElement} */ (document.getElementById(mId)).value = hm.m ? minutesFieldText(hm.m) : '';
  const hint = /** @type {HTMLElement | null} */ (_decHintEl(hId, false));
  if (hint) hint.hidden = true; // the split now shows in the hrs/mins fields
  // (Saturday's cap needs no second pass here: its own listener ran first on this blur, and reads the box as this does.)
  autosave();
}

/**
 * The Saturday contracted-hours cap. It does not re-price: every caller follows it with `autosave()`.
 * CAPPED WHEN THE BOX IS LEFT, WARNED WHILE TYPING: per keystroke it rewrote an edit passing through a
 * larger number ("32" to "36" reads 362) to the cap. The pay maths caps the hours itself (`capHours`).
 * @param {string} hId
 * @param {string} mId
 * @param {string | null} warnId
 * @param {{ cap?: boolean }} [opts]  `cap: false` while the member is still typing in the pair
 * @returns {boolean} whether it REWROTE the boxes (capped them) — the one case leaving the box must save
 */
function onHhMm(hId, mId, warnId, { cap = true } = {}) {
  // Validate Saturday hours don't exceed contracted hours (pro-rated for joining periods)
  if (warnId) {
    const hrs   = hhmmDec(hId, mId);
    const warn  = document.getElementById(warnId);
    const curP  = viewedPeriod();
    const contr = getEffectiveContr(curP);
    if (hrs > contr && !cap) {
      if (warn) { setStatus(warn, `⚠ More than ${contr} hrs, your contracted maximum for this period — it is capped there when you leave the box`); warn.classList.add('show'); }
    } else if (hrs > contr) {
      /** @type {HTMLInputElement} */ (document.getElementById(hId)).value = String(contr);
      /** @type {HTMLInputElement} */ (document.getElementById(mId)).value = minutesFieldText(0);
      if (warn) { setStatus(warn, `⚠ Capped at ${contr} hrs — your contracted maximum for this period`); warn.classList.add('show'); }
      return true;
    } else {
      if (warn) warn.classList.remove('show');
    }
  }
  return false;
}

/** The peer-training count, kept from 0 to 10. @param {number} delta @param {() => void} autosave */
function stepPeer(delta, autosave) {
  const el = /** @type {HTMLElement} */ (document.getElementById('peerVal'));
  el.textContent = String(Math.max(0, Math.min(10, +el.textContent + delta)));
  autosave();
}

/** Take Saturday's cap warning down: it is about what was typed into the payslip that WAS on screen, so a payslip
 *  loaded or cleared starts without it (it stayed up across both until 22 Dec 2026). */
export function takeDownSatWarn() { document.getElementById('satWarn')?.classList.remove('show'); }

/**
 * Wire the Hours card's pairs and the peer stepper.
 * @param {{ autosave: () => void, touched: () => void }} deps `autosave` is the page's save-and-price; `touched` tells
 *   the coordinator a box was really typed in, so a calendar read still in flight leaves it alone
 */
export function wireHoursInputs({ autosave, touched }) {
    // In-flight-edit tracking: genuine input in the Hours card stops a late override-fetch overwriting
    // it. On 'input', so programmatic .value fills never trip it.
    /** @type {HTMLElement|null} */ (document.getElementById('hoursCard'))?.addEventListener('input', touched);

    // Saturday: warned as typed, capped when either box is left (onHhMm says why).
    /** @type {HTMLElement} */ (document.getElementById('satH')).addEventListener('input', () => { onHhMm('satH','satM','satWarn', { cap: false }); autosave(); });
    /** @type {HTMLElement} */ (document.getElementById('satM')).addEventListener('input', () => { clampMins('satM'); onHhMm('satH','satM','satWarn', { cap: false }); autosave(); });
    for (const id of ['satH', 'satM']) {
      // SAVED ON LEAVING ONLY WHEN THE CAP REWROTE THE BOXES: typing saves as it goes, and a save on every
      // blur also saved the display-only gold figures of a box merely tapped and left (invariant 11).
      /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('blur', () => { if (onHhMm('satH','satM','satWarn')) autosave(); });
    }

    // Every other hours pair — minutes clamp + autosave; Saturday's, above, carries the cap as well.
    for (const { cat, hId, mId } of HM_PAIRS) {
      if (cat === 'sat') continue;
      /** @type {HTMLElement} */ (document.getElementById(hId)).addEventListener('input', autosave);
      /** @type {HTMLElement} */ (document.getElementById(mId)).addEventListener('input', () => { clampMins(mId); autosave(); });
    }

    // Decimal auto-correction with its live "= 7h 30m" preview (autoDecimalHours).
    HM_PAIRS.forEach(({ hId: h, mId: m }) => {
      /** @type {HTMLElement} */ (document.getElementById(h)).addEventListener('input', () => decPreview(h));
      /** @type {HTMLElement} */ (document.getElementById(h)).addEventListener('blur', () => autoDecimalHours(h, m, autosave));
    });

    // Peer training stepper — through wireIosTap, like the period arrows (the field in hand commits first)
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('peerMinus')), () => stepPeer(-1, autosave), { releaseFocus: true });
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('peerPlus')),  () => stepPeer(1, autosave), { releaseFocus: true });

    // An edit makes the whole PAIR the member's (_suggestIfBlank): both lose the highlight in the CAPTURE
    // phase, before calculate() reads the class for the "Hours from calendar" chip.
    document.getElementById('hoursCard')?.addEventListener('input', e => {
      const pair = HM_PAIRS.find(p => p.hId === /** @type {HTMLElement} */ (e.target).id || p.mId === /** @type {HTMLElement} */ (e.target).id);
      if (!pair) return;
      for (const id of [pair.hId, pair.mId]) document.getElementById(id)?.classList.remove('roster-suggested');
      // The hint bar is NOT refreshed here: its label reads what is SAVED once no box holds a typed figure, and the
      // keystroke is saved by the bubbling autosave, after this listener — which refreshes it (`autosave`).
    }, true);
}

/**
 * Wire what belongs to this payslip alone beside the hours: its two ticks, and the adjustment with its ± sign.
 * @param {{ autosave: () => void, adj: { negative: boolean, paint(): void } }} deps `adj` is the page's `createAdjSign()`
 */
export function wirePayslipExtras({ autosave, adj }) {
    // Per-period overrides — and the tick that says a payslip has no special-rate hours at all
    /** @type {HTMLElement} */ (document.getElementById('slSkipCheck')).addEventListener('change', autosave);
    document.getElementById('noSpecialCheck')?.addEventListener('change', autosave);
    /** @type {HTMLElement} */ (document.getElementById('otherAdj')).addEventListener('input', () => {
      // A typed negative sets the sign flag; the field keeps the absolute value (the ± button is authoritative).
      const _adjEl = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
      const raw = _adjEl.value;
      const v   = parseSmartFloat(raw);
      if (v < 0) {
        adj.negative = true;
        // String, NOT toFixed: '1.00' left the caret after '.00', so typing "-150" built '1.0050'.
        _adjEl.value = String(Math.abs(v));
      }
      // Positive typed value: leave adj.negative alone — the ± button is authoritative.
      adj.paint();
      autosave();
    });
    // The ± sign, through wireIosTap (paycalc-inputs.js): with the field focused, iOS cancels the click.
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('adjSignBtn')), () => {
      adj.negative = !adj.negative;
      const input = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
      const val   = parseSmartFloat(input.value);
      // At zero the button marks intent only, so the next number typed shows as negative.
      if (val !== 0) input.value = Math.abs(val).toFixed(2);
      adj.paint();
      autosave();
    });
}
