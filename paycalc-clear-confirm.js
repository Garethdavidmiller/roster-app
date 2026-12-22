// @ts-check
/**
 * paycalc-clear-confirm.js — the Pay Calculator's two-tap "Clear all entries".
 *
 * Owns: arming the button, disarming it, and which tap CONFIRMS.
 * Does NOT own: what a clear deletes (paycalc-app.js → clearPeriod, handed in as `onConfirm`), or WHEN the
 * page disarms it — a change of payslip and a hidden tab, both the coordinator's (`reset`).
 *
 * Admin's two-tap controls are their own code (two-tap.js); this one takes from it the minimum gap
 * (`TWO_TAP_MIN_MS`), when an armed question ends (`whenLeft`) and how it is heard (`sayArmed`).
 *
 * ── THE RULES ─────────────────────────────────────────────────────────────────────────────────
 *
 * 1. The first tap ARMS: "Select again to confirm", with NO time limit (two-tap.js → whenLeft says why): a press
 *    anywhere else, focus moving on, Escape or the page put away disarms it.
 * 2. A confirming tap sooner than `TWO_TAP_MIN_MS` after arming is the SAME gesture — a double-tap,
 *    which iOS teaches by swallowing a first tap with the keypad up — never a prompt read and answered. It is
 *    ignored, and the button stays armed for a real answer.
 * 3. The gap is measured on `performance.now()`, not `Date.now()`, as Admin's: it is monotonic, so a clock
 *    correction between the taps cannot shorten or stretch it, and the end-to-end suites pin `Date`, under
 *    which a `Date` gap need not grow.
 * 4. `reset` disarms from anywhere — the coordinator calls it on a change of payslip (arming Clear on payslip
 *    A then switching to B left the confirm live, so ONE tap on B wiped B). A confirm disarms BEFORE `onConfirm`
 *    runs, so nothing it does can find the button still armed.
 */

import { TWO_TAP_MIN_MS, whenLeft, sayArmed } from './two-tap.js';

const IDLE_LABEL = 'Clear all entries';

/**
 * Wire `btn` as a two-tap destructive control.
 * @param {HTMLElement|null} btn  the "Clear all entries" button (nothing is wired without one)
 * @param {() => void} onConfirm  what a confirmed second tap does
 * @returns {{ reset: () => void }}  disarm it, if armed — a no-op otherwise
 */
export function createClearConfirm(btn, onConfirm) {
  let pending = false;
  let armedAt = 0;
  /** @type {(() => void) | undefined} */ let stop;

  const reset = () => {
    if (!pending) return;
    pending = false;
    stop?.(); stop = undefined;
    if (btn) { btn.textContent = IDLE_LABEL; btn.classList.remove('confirming'); }
  };

  const arm = () => {
    if (!btn) return;
    pending = true;
    btn.textContent = 'Select again to confirm'; btn.classList.add('confirming');
    stop = whenLeft(btn, reset);
    sayArmed(btn, 'Clear all entries for this payslip? Select again to confirm.');
    armedAt = performance.now();
  };

  btn?.addEventListener('click', () => {
    if (!pending) { arm(); return; }
    if (performance.now() - armedAt < TWO_TAP_MIN_MS) return;   // still the arming tap's gesture
    reset();
    onConfirm();
  });

  return { reset };
}
