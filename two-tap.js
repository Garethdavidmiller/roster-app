// @ts-check
/**
 * two-tap.js — the two-tap destructive control: tap once to arm ("Delete?"), tap again to confirm.
 *
 * Owns: `twoTap` (the one way to arm a control, and whether a tap confirms), `disarmConfirm`, when an armed question
 * ends (`whenLeft`) and that it is heard (`sayArmed`), `focusStillWith` and `TWO_TAP_MIN_MS`. Does NOT own: what the
 * action does, or the feedback line it reports on (feedback-line.js). One copy, so no two lists that delete the same
 * records can drift. Tests: two-tap.test.mjs, and through each list.
 *
 * ── A DOUBLE TAP IS ONE GESTURE, NOT A QUESTION ANSWERED ──
 *
 * iOS teaches double taps by swallowing a first tap with the keypad up, and the second would delete at once. So the
 * minimum lives in `twoTap`, and `armConfirm` is deliberately NOT exported: a caller that armed it directly and
 * tested `confirming` itself would be the copy that forgot.
 */

import { ONE_GESTURE_MS } from './overlay-tap.js';

/** How long a press that has lifted may take to become its click (`whenLeft`). */
const LANDS_MS = 300;

/**
 * AN ARMED QUESTION HAS NO TIME LIMIT (WCAG 2.2.1): a few seconds is less than a screen reader takes to say it, or a
 * switch user to come back to it. It stays until it is ANSWERED or LEFT: a press anywhere else, focus on another
 * control, Escape, or the page put away (a phone picked up later must not find it armed). Scrolling is not leaving,
 * so a finger is heard as it LIFTS (`pointerup`; a scroll sends `pointercancel`), and `click` for a keyboard or a
 * screen reader. `click` alone misses every control that answers on `touchend` and calls `preventDefault`
 * (paycalc-inputs.js → `wireIosTap`), leaving Pay's Clear armed for a later tap to wipe the payslip.
 *
 * PUT BACK ONCE THE PRESS HAS LANDED, never under it: an armed ✕ is 40px wider ("Delete?"), so putting it back as the
 * finger lifts slides the control beside it out from under the tap. A press's own focus waits with it. A press whose
 * click never comes is given `LANDS_MS`.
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
    const keyed = (/** @type {Event} */ e) => {
        const { key, repeat } = /** @type {KeyboardEvent} */ (e);
        if (key === 'Escape') left();
        // ENTER HELD DOWN IS ONE PRESS: its repeats are clicks to Chrome and Edge, and past the double tap's half second they confirmed this, then the next row's.
        else if (repeat && key === 'Enter' && !away(e)) e.preventDefault();
    };
    const hidden = () => { if (doc.hidden) left(); };
    /** @type {Array<[string, (e: Event) => void]>} */
    const heard = [['pointerdown', down], ['pointercancel', dropped], ['pointerup', lifted], ['click', clicked], ['focusin', focused], ['keydown', keyed], ['visibilitychange', hidden]];
    for (const [type, fn] of heard) doc.addEventListener(type, fn, true);
    return () => { clearTimeout(landing); for (const [type, fn] of heard) doc.removeEventListener(type, fn, true); };
}

/**
 * Say an armed question aloud: a control's own words changing under the finger is not announced by VoiceOver or
 * TalkBack. One polite region per page; emptied, then written a moment later, because writing the same words twice
 * announces nothing.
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
 * Arm the control: its label, class and accessible name change together. A DESTRUCTIVE TWO-STEP CONTROL MUST SAY ITS
 * MEANING CHANGED, so the name becomes "Confirm …"; the idle name is kept on the element, so any exit can restore it
 * and a re-arm never reads "Confirm confirm …". It is never put back while `disabled`, which is how both delete paths
 * mark a delete in flight.
 * @param {HTMLElement} btn
 * @param {string} armedText what the armed control SHOWS
 * @param {string} idleText what it shows again once disarmed
 * @param {string} [armedName] the armed accessible name, where "Confirm " + the idle one would not contain what the
 *   control shows — the bulk button's count, said by a voice user as "Delete 3" (WCAG 2.5.3)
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
 * A confirming tap sooner than this after arming is the SAME gesture. On `performance.now()`, not `Date.now()`: a clock
 * correction cannot shorten or stretch it, and the end-to-end suites pin `Date`, under which no delete could be confirmed.
 */
export const TWO_TAP_MIN_MS = ONE_GESTURE_MS;

/**
 * One tap of a two-tap destructive control, and whether it CONFIRMS. An idle control is armed; an armed one confirms
 * only once `TWO_TAP_MIN_MS` has passed, and otherwise stays armed for a real answer. On `true` the control is still
 * armed: the caller disarms it when the action starts or ends.
 * @param {HTMLElement} btn
 * @param {string} armedText what the armed control shows — ONE word per action: 'Delete?' for one row, `Delete ${n}?`
 *   for several
 * @param {string} idleText what it shows again once disarmed
 * @param {string} [armedName] the armed accessible name (`armConfirm`)
 * @param {string} [armedFor] WHAT was asked about, when that can change under it (the bulk delete's selection): a tap
 *   while armed for something else re-arms, so the count asked about is the count deleted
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
 * Back to idle — label, class and accessible name together, so no exit can restore two of the three.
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
 * (disabled or removed, it drops to <body>). Each delete hands focus to the ✕ now in its place; but a slow one can
 * land after the admin has gone on to type elsewhere, and pulling focus away mid-word would lose keys. Ask this AT
 * THE LANDING.
 * @param {HTMLElement} btn
 * @returns {boolean}
 */
export function focusStillWith(btn) {
    const active = btn.ownerDocument?.activeElement;
    return !active || active === btn || active === btn.ownerDocument.body;
}
