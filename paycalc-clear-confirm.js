// @ts-check
/**
 * paycalc-clear-confirm.js — the Pay Calculator's two-tap "Clear all entries".
 *
 * Owns: arming the button, disarming it, and which tap CONFIRMS. Not what a clear deletes (`onConfirm`), or WHEN the
 * page disarms it (`reset`: a change of payslip, a hidden tab). Admin's two-tap controls are two-tap.js, whose
 * timing and helpers this uses.
 *
 * ── THE RULES ──
 *
 * 1. The first tap ARMS, with NO time limit (two-tap.js → whenLeft says why): a press anywhere else, focus moving on,
 *    Escape or the page put away disarms it.
 * 2. A confirming tap sooner than `TWO_TAP_MIN_MS` is the SAME gesture (iOS teaches double-taps by swallowing a first
 *    tap with the keypad up), never a prompt read and answered. It is ignored, and the button stays armed.
 * 3. The gap is measured on `performance.now()`, not `Date.now()`: a clock correction between the taps cannot change
 *    it, and the end-to-end suites pin `Date`.
 * 4. `reset` disarms from anywhere: a Clear armed on payslip A must not be live on payslip B. A confirm disarms BEFORE
 *    `onConfirm` runs, so nothing it does can find the button still armed.
 */

import { TWO_TAP_MIN_MS, whenLeft, sayArmed } from './two-tap.js';

const IDLE_LABEL = 'Clear all entries';

/**
 * Wire `btn` as a two-tap destructive control.
 * @param {HTMLElement|null} btn  the "Clear all entries" button
 * @param {() => void} onConfirm  what a confirmed second tap does
 * @returns {{ reset: () => void }}  disarm it; a no-op when not armed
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
    if (performance.now() - armedAt < TWO_TAP_MIN_MS) return;   // rule 2
    reset();
    onConfirm();
  });

  return { reset };
}
