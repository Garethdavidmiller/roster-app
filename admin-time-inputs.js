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

let _formatting = false;
let _wired = false;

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
            if (timeInput.classList.contains('day-start')) {
                /** @type {HTMLElement|null} */ (timeInput.closest('.day-row')?.querySelector('.day-end'))?.focus();
            } else if (timeInput.id === 'bulkStart') {
                /** @type {HTMLElement|null} */ (document.getElementById('bulkEnd'))?.focus();
            }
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
        if (invalid) timeInput.setAttribute('aria-invalid', 'true');
        else timeInput.removeAttribute('aria-invalid');
    });
}
