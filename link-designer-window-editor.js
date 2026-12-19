// @ts-check
/**
 * link-designer-window-editor.js — the staffed-window editor on the Link Designer Coverage card: the Mon–Sat and Sunday
 * time boxes, the "(moved)" flag beside the "Staffed window" label, the reset, and the line that says why a pair was
 * refused. DOM wiring only: what a window MAY be is link-designer-window.js's, and the working copy is the
 * coordinator's — READ through `getDesign`, an accepted edit handed back through `setWindow`, which replaces the copy,
 * marks it dirty and repaints, so the one `dirty` flag stays where every unsaved-work question reads it.
 *
 * ── RULES AN EDIT CAN BREAK ─────────────────────────────────────────────────────────────────────
 *
 * 1. **An edit marks the design DIRTY** (`setWindow`): the window is part of the proposal, saved, compared and printed
 *    with it.
 * 2. **An invalid pair is REFUSED, never coerced** — a coerced window prints as one the designer chose. The refusal is
 *    written AFTER `paint()`, which clears the status line; a valid pair, changed or not, clears it.
 * 3. **A box commits on BLUR as well as `change`.** Setting `.value` from `input` resets WebKit's change baseline
 *    (admin-week-editor.js), and `change` never fired on an iPhone. `commit` is idempotent.
 * 4. **A phone's numeric keypad has no colon**, so a time is shaped as typed and settled when the box is left
 *    (clock-input.js) — "240" is 02:40. **Only a whole time is taken**: what clock-input.js leaves unfinished after an
 *    edit ("6:30" from Delete at the front of 16:30) is refused by `windowEditRefusal`, never read as 06:30.
 * 5. **The settled time is written back even when it matches the stored one**, without marking the design dirty — "130"
 *    over a stored 01:30 still read 13:0 after the box was left — and an earlier refusal is cleared: the pair is valid.
 * 6. **A ROW commits when focus LEAVES ITS PAIR, not each box** (`leavesPair`): a pair is one answer, so moving a row
 *    past its own other end (07:15–12:00 to 13:00–23:25) takes the start first and is a backwards pair for a moment.
 *    Committed per box, the 13:00 was refused and thrown away. Moving within the pair settles the box left (rule 4),
 *    nothing more. So the BLUR decides, by its `relatedTarget`: a `change` fired by leaving the box runs first, with
 *    focus on nothing yet (measured in Chromium and WebKit), and does nothing. Only a `change` with focus still in the
 *    box — Enter — commits there and then: an explicit "take this".
 *
 * Tested through its listeners by link-designer-window-editor.test.mjs, and end to end in e2e/link-designer.spec.js.
 */

import { WINDOW_ROWS, normaliseWindow, isDefaultWindow, windowEditRefusal, canonicaliseWindowTime } from './link-designer-window.js';
import { shapeClockBoxInPlace, readClockBox, noteClockBoxBefore } from './clock-input.js';

/**
 * Wire the staffed-window editor, once.
 * @param {{ getDesign: () => ({ window?: any } | null), setWindow: (next: any) => void }} deps
 *   `getDesign` is the working copy, or null; `setWindow` takes an accepted window, replaces the working copy's,
 *   marks it dirty and repaints the Coverage card (which calls the returned `paint`) and compare mode.
 * @returns {() => void} paint — puts the stored window back in the boxes; a no-op on a page without the editor
 */
export function createWindowEditor({ getDesign, setWindow }) {
    const box = /** @type {HTMLElement|null} */ (document.getElementById('windowEditor'));
    if (!box) return () => {};
    const els = {
        monSat: { start: /** @type {HTMLInputElement|null} */ (document.getElementById('winMonSatStart')),
                  end:   /** @type {HTMLInputElement|null} */ (document.getElementById('winMonSatEnd')) },
        sun:    { start: /** @type {HTMLInputElement|null} */ (document.getElementById('winSunStart')),
                  end:   /** @type {HTMLInputElement|null} */ (document.getElementById('winSunEnd')) },
    };
    const status = document.getElementById('winStatus');
    const moved  = /** @type {HTMLElement|null} */ (document.getElementById('winMoved'));
    const reset  = document.getElementById('winReset');
    /** Does focus, going to `to` (a blur's `relatedTarget`), leave this row's pair (rule 6)?
     *  @param {'monSat'|'sun'} row @param {unknown} to */
    const leavesPair = (row, to) => !to || (to !== els[row].start && to !== els[row].end);
    /** Leave a box: commit its row if focus left the pair, else only settle what the box shows (rule 4).
     *  @param {'monSat'|'sun'} row @param {HTMLInputElement} el @param {unknown} to */
    const leave = (row, el, to) => {
        if (leavesPair(row, to)) { commit(row); return; }
        el.value = readClockBox(el).shown;
    };
    // Shaped as typed, and committed on BLUR as well as change (header rules 3, 4 and 6).
    for (const row of WINDOW_ROWS) {
        for (const el of [els[row].start, els[row].end]) {
            el?.addEventListener('beforeinput', () => noteClockBoxBefore(el));   // clock-input.js rule 7
            el?.addEventListener('input', e => { shapeClockBoxInPlace(el, /** @type {InputEvent} */ (e)); });
            el?.addEventListener('blur', e => leave(row, el, /** @type {FocusEvent} */ (e)?.relatedTarget));
            el?.addEventListener('change', () => { if (document.activeElement === el) commit(row); });   // Enter (rule 6)
        }
    }

    function paint() {
        if (!box) return;
        const design = getDesign();
        box.hidden = !design;
        if (!design) return;
        const w = normaliseWindow(design.window);
        for (const row of WINDOW_ROWS) {
            if (els[row].start) els[row].start.value = w[row].start;
            if (els[row].end)   els[row].end.value   = w[row].end;
        }
        // The moved flag sits beside the "Staffed window" label; `.win-status` is for a refusal only.
        if (moved) moved.hidden = isDefaultWindow(w);
        if (status) status.textContent = '';
    }

    /** @param {'monSat'|'sun'} row */
    function commit(row) {
        const design = getDesign();
        if (!design) return;
        const typed = [els[row].start, els[row].end].map(el => (el ? readClockBox(el).shown : ''));   // "240" left as typed is 02:40
        const refused = windowEditRefusal(typed[0], typed[1]);   // the reason that applies, or null
        if (refused) {
            // Put the stored value back and say why — AFTER paint(), which clears the status line.
            paint();
            if (status) status.textContent = refused;
            return;
        }
        const start = canonicaliseWindowTime(typed[0]) || '', end = canonicaliseWindowTime(typed[1]) || '', candidate = { start, end };
        const next = normaliseWindow(design.window);
        if (next[row].start === start && next[row].end === end) {
            // Unchanged, but the box may still show the shape it was typed in ("130" reads 13:0 until it is left):
            // write the settled time back, and mark nothing dirty — rule 5 (external review of v26.87).
            if (els[row].start) els[row].start.value = start;
            if (els[row].end)   els[row].end.value   = end;
            if (status) status.textContent = '';   // a refusal must not outlive the problem it reported (rule 2)
            return;
        }
        next[row] = candidate;
        setWindow(next);   // the working copy, `dirty`, and the Coverage card (which repaints this editor) and compare mode
    }

    reset?.addEventListener('click', () => {
        const design = getDesign();
        if (!design) return;
        if (isDefaultWindow(design.window)) return;
        setWindow(normaliseWindow(null));   // repaints the editor too — no separate paint() needed
    });
    return paint;
}
