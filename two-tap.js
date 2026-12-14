// @ts-check
/**
 * two-tap.js — the two-tap destructive control: tap once to arm ("Delete?"), tap again to confirm.
 *
 * Owns: `twoTap` (the one way to arm a control, and whether a tap confirms), `disarmConfirm`,
 * `focusStillWith` and `TWO_TAP_MIN_MS`.
 * Does NOT own: what the action does, or the feedback line it reports on (feedback-line.js).
 * Used by: the Recorded-dates lists (admin-booked-periods.js), Saved Changes (admin-saved-changes.js) and
 * Operations' email Remove (operations-app.js). Tested by two-tap.test.mjs, and through each list.
 *
 * ONE COPY CANNOT DRIFT: Saved Changes deletes the same records the Recorded-dates lists do, and a second
 * copy of this control kept a five-second disarm timer running that could disarm a re-armed ✕ early or put
 * "✕" back over a slow delete's "…".
 *
 * ── A DOUBLE TAP IS ONE GESTURE, NOT A QUESTION ANSWERED ─────────────
 *
 * The second tap of a double tap met an armed control and deleted at once — and iOS teaches double taps by
 * swallowing a first tap with the keypad up. As the Pay Calculator's Clear (`CLEAR_CONFIRM_MIN_MS`,
 * paycalc-clear-confirm.js), the minimum lives in the one way to arm a control, `twoTap`, so no caller can
 * arm without it. `armConfirm` is deliberately NOT exported: a caller that armed it directly and tested
 * `confirming` itself would be the copy that forgot.
 */

/**
 * Arm a two-tap destructive control: its label, class and accessible name change together. A DESTRUCTIVE
 * TWO-STEP CONTROL MUST SAY ITS MEANING CHANGED, so the name becomes "Confirm …"; the idle name is kept on
 * the element, so any exit — the timer, a failure, success — can restore it, and a re-arm while armed never
 * reads "Confirm confirm …". It disarms itself after five seconds — but never while it is `disabled`, which
 * is how both delete paths mark a delete in flight.
 *
 * The countdown is ONE per control, so a re-arm gets its own five seconds, and it lives ON the control as
 * `armTimer`: e2e/axe.spec.js clears it to hold a confirm open for its scan.
 * @param {HTMLElement} btn
 * @param {string} armedText what the armed control SHOWS
 * @param {string} idleText what it shows again once disarmed
 * @param {string} [armedName] the armed accessible name, where "Confirm " + the idle one would not
 *   contain what the control shows — the bulk button's count, said by a voice user as "Delete 3"
 *   (WCAG 2.5.3; 6 Nov 2026)
 */
function armConfirm(btn, armedText, idleText, armedName) {
    /** @type {HTMLElement & { armedAt?: number }} */ (btn).armedAt = performance.now();
    btn.classList.add('confirming');
    btn.textContent = armedText;
    const idle = btn.dataset.idleLabel || btn.getAttribute('aria-label');
    if (idle) {
        btn.dataset.idleLabel = idle;
        btn.setAttribute('aria-label', armedName ?? `Confirm ${idle.charAt(0).toLowerCase()}${idle.slice(1)}`);
    }
    const b = /** @type {any} */ (btn);
    clearTimeout(b.armTimer);
    b.armTimer = setTimeout(() => {
        if (btn.classList.contains('confirming') && !b.disabled) disarmConfirm(btn, idleText);
    }, 5000);
}

/**
 * A confirming tap sooner than this after arming is the SAME gesture — a double tap — never a question read
 * and answered (the Pay Calculator's `CLEAR_CONFIRM_MIN_MS`). On `performance.now()`, not `Date.now()`:
 * monotonic, so a clock correction cannot shorten or stretch it, and the end-to-end suites pin `Date` with
 * `page.clock.setFixedTime`, under which a `Date` gap never grows and no delete could ever be confirmed.
 */
export const TWO_TAP_MIN_MS = 500;

/**
 * One tap of a two-tap destructive control, and whether it CONFIRMS. An idle control is armed and the
 * tap confirms nothing; an armed one confirms only once `TWO_TAP_MIN_MS` has passed since it was
 * armed, so the second tap of a double tap is ignored and the control stays armed for a real answer.
 * On `true` the control is still armed: the caller disarms it, as it always has, when the action
 * starts or ends.
 *
 * `armedFor` names WHAT was asked about — the bulk delete's selection. A tap while armed for
 * something else re-arms for the new thing, with its own count and its own minimum, so the count asked
 * about is the count deleted.
 * @param {HTMLElement} btn
 * @param {string} armedText what the armed control shows — ONE word per action: 'Delete?' for one row,
 *   `Delete ${n}?` for several
 * @param {string} idleText what it shows again once disarmed
 * @param {string} [armedName] the armed accessible name (`armConfirm`)
 * @param {string} [armedFor] what this arming is for, when that can change under it
 * @returns {boolean} true: carry out the action now
 */
export function twoTap(btn, armedText, idleText, armedName, armedFor = '') {
    if (!btn.classList.contains('confirming') || (btn.dataset.armedFor ?? '') !== armedFor) {
        if (armedFor) btn.dataset.armedFor = armedFor; else delete btn.dataset.armedFor;
        armConfirm(btn, armedText, idleText, armedName);
        return false;
    }
    return performance.now() - (/** @type {HTMLElement & { armedAt?: number }} */ (btn).armedAt ?? 0) >= TWO_TAP_MIN_MS;
}

/**
 * The armed control back to idle — label, class and accessible name together, so no exit can
 * restore two of the three — and its countdown stopped.
 * @param {HTMLElement} btn @param {string} idleText
 */
export function disarmConfirm(btn, idleText) {
    const b = /** @type {any} */ (btn);
    clearTimeout(b.armTimer);
    b.armTimer = undefined;
    btn.classList.remove('confirming');
    btn.textContent = idleText;
    if (btn.dataset.idleLabel) btn.setAttribute('aria-label', btn.dataset.idleLabel);
}

/**
 * Whether focus is still the control's to hand on when its action lands: on the control itself, or on nothing
 * (disabled while it worked, or removed by a redraw, it drops to <body>). Each delete hands focus on as it lands —
 * to the ✕ now in its place — so a keyboard user is not left at the top of the page; but a slow delete can land
 * after the admin has gone on to type somewhere else, and pulling focus away mid-word lost the next keys
 * (slow-save audit, 14 Dec 2026). Ask this AT THE LANDING, beside what the press recorded.
 * @param {HTMLElement} btn
 * @returns {boolean}
 */
export function focusStillWith(btn) {
    const active = btn.ownerDocument?.activeElement;
    return !active || active === btn || active === btn.ownerDocument.body;
}
