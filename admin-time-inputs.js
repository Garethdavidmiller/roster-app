// @ts-check
/**
 * admin-time-inputs.js — the Admin week grid's time boxes: what each keystroke shows, where focus goes once a
 * time is complete, and how an unfinished or impossible time is flagged.
 *
 * Owns: three DELEGATED `document` listeners for every `.time-input` (the per-row start/end boxes and
 *   the bulk bar's `#bulkStart`/`#bulkEnd`) — `beforeinput` (what the box held), `input` (shape and move
 *   on) and `focusout` (settle and flag).
 * Does NOT own: the typing RULES (`formatClockInput` / `finaliseClockInput`, clock-input.js —
 *   "0730" → "07:30", "630" → "06:30" as typed, "240" → "02:40" once the box is left) or what a valid
 *   time is (`isClockTime`, clock-input.js); nor the row's staged state, which the editor marks from its
 *   own `input` listener on each box.
 *
 * This cluster needs nothing from the editor — no state, no injected service — the shape of a real seam (as
 * `admin-week-row-state.js`). The focus move is wiring and stays here; the typing rule is clock-input.js's
 * alone and never restated, so the week grid and every other clock box cannot drift apart.
 *
 * ── THE RE-ENTRY GUARD IS LOAD-BEARING ─────────────────────────────────────────────────────────
 *
 * Assigning to `value` inside an `input` listener fires ANOTHER `input` event on iOS Safari (not on Android
 * Chrome). Without `_formatting` the handler reformats its own output.
 *
 * ── THE BOX IS SHAPED BEFORE ANYTHING READS IT ─────────────────────────────────────────────────────
 *
 * Each row counts the line beside Save from its own `input` and `change` listeners on the box (admin-week-editor.js).
 * Those run in the TARGET phase, which comes before a `document` listener in the bubble phase — so the count read
 * "945" (no time, no line for that day) and the shaper wrote "09:45" after it, with no event to count again. So:
 *   · the typing shaper listens in the CAPTURE phase, before the box's own listeners, which read the shaped value;
 *   · settling a box that is left ("240" → "02:40") comes after `change` has fired, so when it changes the value
 *     it says so with one `input` event of its own (under `_formatting`, so the shaper leaves it alone), and the
 *     row counts the settled time.
 */

import { shapeClockBoxInPlace, readClockBox, noteClockBoxBefore, isClockTime } from './clock-input.js';

let _formatting = false;
let _wired = false;

/** Attach the three delegated listeners, once per page life. @returns {void} */
export function initTimeInputs() {
    if (_wired) return;
    _wired = true;
    // What the box held before each change (clock-input.js rule 7) — the edit rule asks it, never guesses.
    document.addEventListener('beforeinput', e => {
        const t = /** @type {Element} */ (e.target);
        if (t?.classList?.contains('time-input')) noteClockBoxBefore(/** @type {HTMLInputElement} */ (t));
    });
    // Typing 4 digits auto-inserts the colon: "0730" → "07:30". CAPTURE: shaped before the row reads it (header).
    document.addEventListener('input', e => {
        if (_formatting || !/** @type {Element} */ (e.target).classList.contains('time-input')) return;
        const timeInput = /** @type {HTMLInputElement} */ (e.target);
        timeInput.classList.remove('input-error');
        timeInput.removeAttribute('aria-invalid');
        _formatting = true;
        shapeClockBoxInPlace(timeInput, /** @type {InputEvent} */ (e));
        _formatting = false;
        // A complete time moves on: start → its row's end, bulk start → bulk end. A REAL time, not
        // five characters: "24:00" fills the box too, and moving on from it would leave an
        // impossible finish behind with the cursor already somewhere else.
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
        // Leaving the box is what settles a three-digit "240" as 02:40 (clock-input.js); the save
        // reads `.value`, so the settled form is the one written.
        const read = readClockBox(timeInput);   // the one reading of a box that is left (clock-input.js)
        if (read.shown !== timeInput.value) {
            timeInput.value = read.shown;
            // …and the row counts what was settled (header): one `input`, which the shaper above lets pass.
            _formatting = true;
            try { timeInput.dispatchEvent(new Event('input', { bubbles: true })); } finally { _formatting = false; }
        }
        if (read.status === 'empty') { timeInput.classList.remove('input-error'); timeInput.removeAttribute('aria-invalid'); return; }
        const invalid = read.status !== 'time';
        timeInput.classList.toggle('input-error', invalid);
        // Expose the failure to assistive tech, not just via the CSS class. The input
        // already points at its error span through aria-describedby.
        if (invalid) timeInput.setAttribute('aria-invalid', 'true');
        else timeInput.removeAttribute('aria-invalid');
    });
}
