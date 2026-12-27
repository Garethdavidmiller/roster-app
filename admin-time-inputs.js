// @ts-check
/**
 * admin-time-inputs.js — the Admin week grid's time boxes: what each keystroke shows, where focus goes once a time is
 * complete, and how an unfinished or impossible time is flagged.
 *
 * Owns: three DELEGATED `document` listeners for every `.time-input` (the per-row boxes and the bulk bar's
 * `#bulkStart`/`#bulkEnd`): `beforeinput` (what the box held), `input` (shape and move on) and `focusout` (settle and
 * flag).
 * Does NOT own: the typing rules or what a valid time is (clock-input.js, never restated here), nor the row's staged
 * state, which the editor marks from its own listener on each box.
 *
 * ── THE RE-ENTRY GUARD IS LOAD-BEARING ──
 * Assigning to `value` inside an `input` listener fires ANOTHER `input` event on iOS Safari (not Android Chrome).
 * Without `_formatting` the handler reformats its own output.
 *
 * ── THE BOX IS SHAPED BEFORE ANYTHING READS IT ──
 * Each row counts the line beside Save from its own `input` and `change` listeners on the box (admin-week-editor.js),
 * in the TARGET phase, before a bubble-phase `document` listener: it would read "945", no time, and nothing would
 * count again after "09:45" was written. So:
 *   · the typing shaper listens in the CAPTURE phase;
 *   · settling a box that is left ("240" → "02:40") comes after `change` has fired, so when it changes the value it
 *     fires one `input` event of its own, under `_formatting`, and the row counts the settled time.
 */

import { shapeClockBoxInPlace, readClockBox, noteClockBoxBefore, isClockTime } from './clock-input.js';
import { scrollMotion } from './card-collapse.js';

let _formatting = false;
let _wired = false;

/** How long after a box is left its message is looked for: past the press that left it, so nothing moves under a finger or
 *  a mouse button still down, and past a phone's keyboard closing. */
const REVEAL_AFTER_MS = 300;

/**
 * Bring "That isn’t a time" into view. It opens BELOW the box, so low on a phone it opened under the Unsaved bar: a red
 * box, and the reason hidden until Save. `nearest` moves the page no further than it must, and the root's scroll padding
 * (admin-staged.css) clears the bar. TWO FRAMES after the wait, as `revealOtherChoices` (admin-week-editor.js): the bar's
 * height is only measured at a frame's layout, and on a slow phone the timer can fire before any frame has been drawn
 * since the bar rose. The padding was then 12px, and the page did not move.
 * @param {HTMLInputElement} box  the one just left, still wrong
 */
function revealTimeError(box) {
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        const msg = box.isConnected && box.classList.contains('input-error') ? box.closest('.day-row')?.querySelector('.time-error-msg') : null;
        msg?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() });
    })), REVEAL_AFTER_MS);
}

/** Attach the three delegated listeners, once per page life. @returns {void} */
export function initTimeInputs() {
    if (_wired) return;
    _wired = true;
    // What the box held before each change: the edit rule asks it, never guesses (clock-input.js rule 7).
    document.addEventListener('beforeinput', e => {
        const t = /** @type {Element} */ (e.target);
        if (t?.classList?.contains('time-input')) noteClockBoxBefore(/** @type {HTMLInputElement} */ (t));
    });
    // "0730" → "07:30". CAPTURE: shaped before the row reads it (header).
    document.addEventListener('input', e => {
        if (_formatting || !/** @type {Element} */ (e.target).classList.contains('time-input')) return;
        const timeInput = /** @type {HTMLInputElement} */ (e.target);
        timeInput.classList.remove('input-error');
        timeInput.removeAttribute('aria-invalid');
        _formatting = true;
        shapeClockBoxInPlace(timeInput, /** @type {InputEvent} */ (e));
        _formatting = false;
        // A complete time moves on: start → end. A REAL time, not five characters: "24:00" fills the box too, and
        // moving on would leave an impossible time behind.
        if (isClockTime(timeInput.value)) {
            const end = /** @type {HTMLInputElement|null} */ (timeInput.classList.contains('day-start')
                ? timeInput.closest('.day-row')?.querySelector('.day-end') : timeInput.id === 'bulkStart' ? document.getElementById('bulkEnd') : null);
            end?.focus();
            end?.select?.();   // as Tab would: a full box takes no digit, so the usual end time could not be typed over
        }
    }, true);

    document.addEventListener('focusout', e => {
        if (!/** @type {Element} */ (e.target).classList.contains('time-input')) return;
        const timeInput = /** @type {HTMLInputElement} */ (e.target);
        // Leaving the box settles a three-digit "240" as 02:40; the save reads `.value`, so that is what is written.
        const read = readClockBox(timeInput);
        if (read.shown !== timeInput.value) {
            timeInput.value = read.shown;
            // The row counts what was settled (header).
            _formatting = true;
            try { timeInput.dispatchEvent(new Event('input', { bubbles: true })); } finally { _formatting = false; }
        }
        if (read.status === 'empty') { timeInput.classList.remove('input-error'); timeInput.removeAttribute('aria-invalid'); return; }
        const invalid = read.status !== 'time';
        timeInput.classList.toggle('input-error', invalid);
        // For assistive tech too; the input already points at its error span through aria-describedby.
        if (invalid) { timeInput.setAttribute('aria-invalid', 'true'); revealTimeError(timeInput); }
        else timeInput.removeAttribute('aria-invalid');
    });
}
