// @ts-check
/**
 * two-tap.js — the two-tap destructive control: tap once to arm ("Delete?"), tap again to confirm.
 *
 * Owns: `twoTap` (the one way to arm a control, and whether a tap confirms), `disarmConfirm`, when an armed
 * question ends (`whenLeft`) and that it is heard (`sayArmed`), `focusStillWith` and `TWO_TAP_MIN_MS`.
 * Does NOT own: what the action does, or the feedback line it reports on (feedback-line.js).
 * Used by: the Recorded-dates lists (admin-booked-periods.js), Saved Changes (admin-saved-changes.js) and
 * Operations' email Remove (operations-accounts.js). Tested by two-tap.test.mjs, and through each list.
 *
 * ONE COPY CANNOT DRIFT: Saved Changes deletes the same records the Recorded-dates lists do, and a second
 * copy of this control once put "✕" back over a slow delete's "…".
 *
 * ── A DOUBLE TAP IS ONE GESTURE, NOT A QUESTION ANSWERED ─────────────
 *
 * The second tap of a double tap met an armed control and deleted at once — and iOS teaches double taps by
 * swallowing a first tap with the keypad up. As for the Pay Calculator's Clear (paycalc-clear-confirm.js,
 * which imports it), the minimum lives in the one way to arm a control, `twoTap`, so no caller can
 * arm without it. `armConfirm` is deliberately NOT exported: a caller that armed it directly and tested
 * `confirming` itself would be the copy that forgot.
 */

/** How long a press that has lifted may take to become its click (`whenLeft`). */
const LANDS_MS = 300;

/**
 * AN ARMED QUESTION HAS NO TIME LIMIT (accessibility audit, 22 Dec 2026; WCAG 2.2.1). It used to lapse after five
 * seconds here and three on the Pay Calculator, which is less than a screen reader takes to say it, or a switch user to
 * come back to it: for them the control could never be confirmed. It now stays until it is ANSWERED or LEFT: a press
 * anywhere else, focus on another control, Escape, or the page put away (a phone picked up later must not find it
 * armed). Scrolling is not leaving, so a finger is heard as it LIFTS (`pointerup`; a scroll sends `pointercancel` instead), and
 * `click` for a keyboard or a screen reader. `click` alone missed every control that answers on `touchend` and calls
 * `preventDefault` (paycalc-inputs.js → `wireIosTap`): Pay's Clear stayed armed behind "Fill from calendar", and one later
 * tap wiped the payslip (23 Dec 2026).
 *
 * PUT BACK ONCE THE PRESS HAS LANDED, never under it: an armed ✕ is 40px wider ("Delete?"), so putting it back as the
 * finger lifted slid Saved Changes' Edit out from under it, and the tap did nothing. A press's own focus waits with it. A
 * press whose click never comes (it was swallowed) is given `LANDS_MS`.
 * @param {HTMLElement} btn the armed control
 * @param {() => void} left  put it back to idle
 * @returns {() => void} stop listening — called by whatever disarms it
 */
export function whenLeft(btn, left) {
    const doc = btn.ownerDocument;
    if (!doc?.addEventListener) return () => {};
    let pressing = false;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let landing;
    const away = (/** @type {Event} */ e) => !btn.contains(/** @type {Node} */ (e.target));
    const down = () => { pressing = true; };
    const dropped = () => { pressing = false; };
    const lifted = (/** @type {Event} */ e) => { clearTimeout(landing); landing = setTimeout(() => { pressing = false; if (away(e)) left(); }, LANDS_MS); };
    const clicked = (/** @type {Event} */ e) => { clearTimeout(landing); pressing = false; if (away(e)) left(); };
    const focused = (/** @type {Event} */ e) => { if (!pressing && away(e)) left(); };
    const escaped = (/** @type {Event} */ e) => { if (/** @type {KeyboardEvent} */ (e).key === 'Escape') left(); };
    const hidden = () => { if (doc.hidden) left(); };
    /** @type {Array<[string, (e: Event) => void]>} */
    const heard = [['pointerdown', down], ['pointercancel', dropped], ['pointerup', lifted], ['click', clicked], ['focusin', focused], ['keydown', escaped], ['visibilitychange', hidden]];
    for (const [type, fn] of heard) doc.addEventListener(type, fn, true);
    return () => { clearTimeout(landing); for (const [type, fn] of heard) doc.removeEventListener(type, fn, true); };
}

/**
 * Say an armed question aloud. A control's own words changing under the finger is not announced by VoiceOver or
 * TalkBack, so a screen-reader user pressed ✕ and heard nothing. One polite region per page, made on first need;
 * emptied, then written a moment later, because writing the same words twice announces nothing.
 * @param {HTMLElement} btn @param {string} words
 */
export function sayArmed(btn, words) {
    const doc = btn.ownerDocument;
    if (!doc?.body?.append) return;
    let region = doc.getElementById('twoTapSay');
    if (!region) {
        region = doc.createElement('p');
        region.id = 'twoTapSay';
        region.className = 'visually-hidden';
        region.setAttribute('role', 'status');
        doc.body.append(region);
    }
    const said = region;
    said.textContent = '';
    setTimeout(() => { said.textContent = words; }, 60);
}

/**
 * Arm a two-tap destructive control: its label, class and accessible name change together. A DESTRUCTIVE
 * TWO-STEP CONTROL MUST SAY ITS MEANING CHANGED, so the name becomes "Confirm …"; the idle name is kept on
 * the element, so any exit — left, a failure, success — can restore it, and a re-arm while armed never
 * reads "Confirm confirm …". It stands until it is answered or left (`whenLeft`) — and is never put back while it is
 * `disabled`, which is how both delete paths mark a delete in flight.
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
    b.stopArm?.();
    b.stopArm = whenLeft(btn, () => { if (btn.classList.contains('confirming') && !b.disabled) disarmConfirm(btn, idleText); });
    const name = btn.getAttribute('aria-label') || armedText;
    sayArmed(btn, /\bagain\b/.test(name) ? name : `${name}${/[?.!]$/.test(name) ? '' : '.'} Select again to confirm.`);
}

/**
 * A confirming tap sooner than this after arming is the SAME gesture — a double tap — never a question read
 * and answered (the Pay Calculator's Clear reads it too). On `performance.now()`, not `Date.now()`:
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
 * restore two of the three — and nothing left listening.
 * @param {HTMLElement} btn @param {string} idleText
 */
export function disarmConfirm(btn, idleText) {
    const b = /** @type {any} */ (btn);
    b.stopArm?.();
    b.stopArm = undefined;
    btn.classList.remove('confirming');
    btn.textContent = idleText;
    if (btn.dataset.idleLabel) btn.setAttribute('aria-label', btn.dataset.idleLabel);
}

/**
 * Whether focus is still the control's to hand on when its action lands: on the control itself, or on nothing
 * (disabled while it worked, or removed by a redraw, it drops to <body>). Each delete hands focus on as it lands —
 * to the ✕ now in its place — so a keyboard user is not left at the top of the page; but a slow delete can land
 * after the admin has gone on to type somewhere else, and pulling focus away mid-word would lose the next keys.
 * Ask this AT THE LANDING, beside what the press recorded.
 * @param {HTMLElement} btn
 * @returns {boolean}
 */
export function focusStillWith(btn) {
    const active = btn.ownerDocument?.activeElement;
    return !active || active === btn || active === btn.ownerDocument.body;
}
