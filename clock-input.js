// @ts-check
/**
 * clock-input.js — the rules of a TEXT clock box: what counts as a time, what the box shows while one is
 * typed, and what it holds once left. Pure and import-free; the one fact a string cannot carry — whether an
 * entry EDITS a time the box held — is remembered per box (`shapeClockBox`, `settleClockBox`).
 *
 * Two screens type times into text boxes rather than `<input type="time">` (the roster review's entry
 * control, the Admin week grid via admin-time-inputs.js), because Chromium renders the native control from OS settings (`06:00 AM` beside 24-hour badges).
 * That loses validation and typing help; both are paid back here, once.
 *
 * `isClockTime` ACCEPTS; `formatClockInput` and `finaliseClockInput` SHAPE — never widening what the guard
 * admits.
 *
 * **A screen asks a box ONE question when it is left: `readClockBox`** — a time, empty, or a refusal with its
 * reason, never a string to judge itself (one screen once took an unfinished edit "6:30" as 06:30).
 * `clockBoxCallers` in clock-input.test.mjs holds every caller to it.
 */

/**
 * Is `v` a REAL clock time in `HH:MM`, not merely the shape of one?
 *
 * What a text box costs is the browser's free validation, and nothing else rejects `29:00` or
 * `99:99`; a shape test alone let both through, to be read as nonsense by every duration helper
 * downstream. `24:00` is refused with them: the roster writes a midnight finish as `00:00`
 * (`15:00-00:00` appears on the real Supervisor sheet), and an overnight range is expressed by
 * end < start.
 * @param {string} v
 * @returns {boolean}
 */
export function isClockTime(v) {
    const m = /^(\d{2}):(\d{2})$/.exec(String(v ?? ''));
    return !!m && +m[1] <= 23 && +m[2] <= 59;
}

/**
 * What a TEXT clock box shows after each keystroke: the numeric keypad has no colon, so a box
 * demanding `HH:MM` could not be filled from a phone. Keep the digits (at most four); the colon goes after
 * the hour once there is one; a four-digit non-time ("2400", "6300") is left for `isClockTime` to refuse —
 * reshaping would invent one. Assigning the same value is a caret no-op, so callers may assign
 * unconditionally.
 * THREE DIGITS ARE RESHAPED HERE ONLY WHEN NO FOURTH COULD FOLLOW: a first digit 3–9 cannot begin an hour, so
 * "630" becomes 06:30 at once; "240" may be the start of "2400", so a first pair 24–29 waits for the box to
 * be left (`finaliseClockInput`) — reading it at once saved midnight finishes as 02:40. (A whole-string test
 * passed; a box is filled a key at a time.)
 * @param {string} raw  whatever is in the box
 * @param {{ edited?: boolean }} [opts]  `edited`: three digits left by deleting from a time (`shapeClockBox`) — never padded
 * @returns {string}
 */
export function formatClockInput(raw, { edited = false } = {}) {
    let d = String(raw ?? '').replace(/[^0-9]/g, '').slice(0, 4);
    if (d.length === 3 && +d[0] >= 3 && !edited) d = '0' + d;
    return d.length >= 3 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

/**
 * What a TEXT clock box should hold once it is LEFT — on blur, or before its value is read. The
 * keystroke rule above, plus the one reading it has to defer: three digits whose first pair cannot
 * be an hour ("240", "253") are a dropped leading zero (02:40, 02:53). Leaving the box is what says
 * no fourth digit is coming. Anything else is what `formatClockInput` shows, so a box that already
 * holds a time, or an impossible one, is unchanged.
 * @param {string} raw  whatever is in the box
 * @param {{ edited?: boolean }} [opts]  `edited`: the digits are what is left of a time (`settleClockBox`) — never a dropped zero
 * @returns {string}
 */
export function finaliseClockInput(raw, { edited = false } = {}) {
    const d = String(raw ?? '').replace(/[^0-9]/g, '').slice(0, 4);
    // ANY three digits left in the box are a dropped zero when that reads as a time (owner decision): "130"
    // can only mean 01:30, not "13:0" refused at Save — and a keyboard that types a colon
    // makes it common ("1:30" is the digits 130). A reading that is no time ("199", 01:99) is left as typed.
    // NOT FOR AN EDIT: `edited` says the digits were left by deleting from a
    // time, so they are what is left of THAT time, not a new one typed short.
    if (d.length === 3 && !edited) {
        const dropped = `0${d[0]}:${d.slice(1)}`;
        if (isClockTime(dropped)) return dropped;
    }
    return formatClockInput(raw, { edited });
}

// ── A NEW TIME TYPED SHORT, OR WHAT IS LEFT OF AN OLD ONE ── The dropped-zero shortcuts are right for a time
// TYPED and wrong for one EDITED: deleting the last 0 of 22:30 leaves "22:3", which would settle to 02:23 — valid,
// so saved. A string cannot tell them apart, so each box remembers whether its digits are what is left of a time
// it held; if so, no shortcut applies, and the incomplete time is refused at Save.
// The memory is a WeakMap keyed by the box, holding what it last showed:
//   1. AN EDIT KEEPS WHAT IS IN THE BOX — digits and colon where the member left them, never re-split
//      (re-splitting would move the colon and turn an intended 12:30 into 23:01). With no colon left, it goes
//      after the hour as usual.
//   2. TYPING OVER PART OF A TIME IS AN EDIT, as deleting from one is (typing 4 over the 30 of 22:30 settled
//      to 02:24). When none of the held digits survive (select all, then type or paste), it is a new time.
//   3. A deletion leaving two or three digits is an edit when the box held a time, or was never seen (its
//      value came from the page).
//   4. THE FLAG CLEARS when the box holds a complete time again, or is emptied to one digit or none (how a
//      new time starts).
//   5. A BOX THE PAGE HAS WRITTEN SINCE is read the safe way, as an edit: a remembered value differing from
//      what it shows on a deletion, or digits that could not follow from memory plus the keys typed
//      (`couldFollow`) — a prefill, a redraw (e2e/clock-box-properties.spec.js).
//   7. WHAT THE BOX HELD IS ASKED, NOT GUESSED: every caller reports `beforeinput` (`noteClockBoxBefore`)
//      with the old value and selection; an entry is an EDIT exactly when the box held a complete time (or an
//      unfinished edit of one) and some of its digits lie outside what the change replaced — whatever made it
//      (key, paste, composition, autofill). What was typed is never read for this (a paste cut short by the
//      five-character box lands less than it says). Rules 3–5 apply only to a box whose caller never reported
//      `beforeinput`.
//   6. THE CARET STAYS WITH ITS DIGITS: writing a reshaped value throws the caret to the end, so a later edit
//      landed in the wrong place (21:30 saved as 22:31). Every caller writes through `shapeClockBoxInPlace`,
//      which restores it after as many digits as stood before it (one more for a supplied zero).

/** @type {WeakMap<object, { last: string, edited: boolean }>} */
const boxes = new WeakMap();
/** What each box held just before the change being shaped, and its selection (rule 7), set by
 *  `noteClockBoxBefore`, used once. @type {WeakMap<object, { value: string, from: number|null, to: number|null }>} */
const heldBefore = new WeakMap();

/**
 * Report what a text clock box holds just BEFORE a change (rule 7): call it from the box's `beforeinput` listener,
 * beside the `input` listener that calls `shapeClockBoxInPlace`.
 * @param {{ value: string }} box
 */
export function noteClockBoxBefore(box) {
    const b = /** @type {{ value: string, selectionStart?: number|null, selectionEnd?: number|null }} */ (box);
    heldBefore.set(box, {
        value: b.value,
        from: typeof b.selectionStart === 'number' ? b.selectionStart : null,
        to: typeof b.selectionEnd === 'number' ? b.selectionEnd : null,
    });
}

/** @param {string} v @returns {string} */
const digitsOf = v => String(v ?? '').replace(/[^0-9]/g, '').slice(0, 4);

/** Is `few` what is left of `many` after some of its digits are deleted? @param {string} few @param {string} many */
function leftAfterDeleting(few, many) {
    let i = 0;
    for (const c of many) if (c === few[i]) i++;
    return few.length < many.length && i === few.length;
}

/** The box as the member left it (rule 1): its digits, at most four, and the first colon where it stands.
 *  @param {string} v @returns {string} */
function asLeft(v) {
    let out = '', digits = 0, colon = false;
    for (const c of String(v ?? '')) {
        if (c >= '0' && c <= '9' && digits < 4) { out += c; digits++; }
        else if (c === ':' && !colon) { out += c; colon = true; }
    }
    return out;
}

/** Rule 1 applies: an unfinished edit whose colon the member left in place.
 *  @param {string} v @param {string} d  its digits @param {boolean} edited */
const keepsAsLeft = (v, d, edited) => edited && d.length < 4 && String(v ?? '').includes(':');

/** Is `few` `many` with some digits removed, in order (or `many` itself)? @param {string} few @param {string} many */
function within(few, many) {
    let i = 0;
    for (const c of many) if (c === few[i]) i++;
    return i === few.length;
}

/** Could the digits `now` have come from the remembered `before` by typing `typed` into it, over a selection or
 *  not (rule 5)? An unknown key (`typed` not digits) is given the benefit of the doubt.
 *  @param {string} now @param {string} before @param {string} typed */
function couldFollow(now, before, typed) {
    if (!/^\d+$/.test(typed)) return true;
    for (let i = 0; i + typed.length <= now.length; i++) {
        if (now.slice(i, i + typed.length) === typed && within(now.slice(0, i) + now.slice(i + typed.length), before)) return true;
    }
    return false;
}

/** Did typing `typed` over the held digits `before` leave some of them beside it (rule 2)?
 *  @param {string} now  the digits now @param {string} before  the digits held @param {string} typed  the digits typed */
function typedOverPart(now, before, typed) {
    const kept = now.length - typed.length;
    return kept > 0 && now.length <= before.length;
}

/** @typedef {{ inputType?: string, data?: string | null } | null | undefined} ClockInputEvent */

/** Do these digits make a whole time? @param {string} d */
const isWholeTime = d => isClockTime(formatClockInput(d));
/** @param {ClockInputEvent} event */
const isDeletion = event => String(event?.inputType ?? '').startsWith('delete');

/**
 * Rule 7: what the box held, and what the change replaced, are known — an EDIT is a complete time, or an unfinished
 * edit of one, of which some digits survive.
 * @param {{ value: string, from: number|null, to: number|null }} held what the box held before the change
 * @param {{ last: string, edited: boolean }|undefined} seen @param {ClockInputEvent} event
 */
function editsWhatWasHeld({ value, from, to }, seen, event) {
    const digits = digitsOf(value);
    const heldTime = digits.length === 4 && isWholeTime(digits);
    const heldEdit = seen !== undefined && seen.last === digits && seen.edited;
    if (!heldTime && !heldEdit) return false;
    // A deletion leaves the rest; anything else replaced its selection. Unknown selection: the safe reading.
    if (isDeletion(event) || from === null || to === null) return true;
    return digitsOf(value.slice(0, from) + value.slice(to)).length > 0;
}

/**
 * Rules 3–5: a box whose caller never reported `beforeinput`, read from what it was last seen to hold.
 * @param {string} d the digits it holds now
 * @param {{ last: string, edited: boolean }|undefined} seen @param {ClockInputEvent} event
 */
function editsWhatWasSeen(d, seen, event) {
    if (isDeletion(event)) return seen === undefined || seen.edited || !leftAfterDeleting(d, seen.last) || isWholeTime(seen.last);
    const keystroke = event?.inputType === 'insertText';
    // What was typed: the event's own `data` — one digit when a browser leaves it out of a keystroke.
    const typed = event?.data == null ? (keystroke ? 'x' : '') : digitsOf(event.data);
    // Rule 5: a memory the box's digits cannot have come from is the page's writing, not the member's — and a
    // keystroke into a box the page filled is over its stored time.
    if (seen === undefined || !couldFollow(d, seen.last, typed)) return keystroke && typed !== '' && typedOverPart(d, '9999', typed);
    return seen.edited || (isWholeTime(seen.last) && typed !== '' && typedOverPart(d, seen.last, typed));
}

/**
 * What a text clock box should show after an INPUT event: `formatClockInput`, told whether this entry is
 * an edit of a time the box held — and, while it is one and unfinished, the box as the member left it
 * (rule 1). Call it from the box's `input` handler, with the event.
 * @param {{ value: string }} box  the input element
 * @param {ClockInputEvent} [event]  the `input` event: `inputType` says
 *   whether this was a deletion, `data` what was typed
 * @returns {string}
 */
export function shapeClockBox(box, event) {
    const d = digitsOf(box.value);
    const seen = boxes.get(box);
    const held = heldBefore.get(box);
    heldBefore.delete(box);
    // Rule 4: a box emptied to one digit or none is how a new time starts.
    const edited = d.length > 1 && (held ? editsWhatWasHeld(held, seen, event) : editsWhatWasSeen(d, seen, event));
    const shaped = keepsAsLeft(box.value, d, edited) ? asLeft(box.value) : formatClockInput(box.value, { edited });
    // …and a complete time again ends the edit.
    boxes.set(box, { last: digitsOf(shaped), edited: edited && !isClockTime(shaped) });
    return shaped;
}

/**
 * `shapeClockBox`, WRITTEN INTO the box with its caret kept beside its digits (rule 6) — what every text clock box's
 * `input` handler calls. A value that does not change is not written, so the caret is not touched at all.
 * @param {{ value: string, selectionStart?: number | null, setSelectionRange?: (a: number, b: number) => void }} box
 * @param {ClockInputEvent} [event]
 * @returns {string} what the box now holds
 */
export function shapeClockBoxInPlace(box, event) {
    const raw = box.value;
    const caret = typeof box.selectionStart === 'number' ? box.selectionStart : raw.length;
    const shaped = shapeClockBox(box, event);
    if (shaped === raw) return shaped;
    let digitsBefore = digitsOf(raw.slice(0, caret)).length;
    if (digitsOf(shaped) === '0' + digitsOf(raw)) digitsBefore += 1;   // a zero the box supplied sits before them
    box.value = shaped;
    let at = 0;
    for (let seenDigits = 0; at < shaped.length && seenDigits < digitsBefore; at++) if (/\d/.test(shaped[at])) seenDigits++;
    // A Delete that took only the colon, which the box puts straight back, steps over it — or the next Delete takes it
    // again and the box never changes (the review of rule 6).
    if (String(event?.inputType ?? '') === 'deleteContentForward' && shaped[at] === ':') at += 1;
    try { box.setSelectionRange?.(at, at); } catch { /* a box that takes no caret keeps none */ }
    return shaped;
}

/**
 * What a text clock box should hold once it is LEFT: `finaliseClockInput`, told whether its digits are
 * what is left of a time it held (`shapeClockBox`) — and an unfinished edit left as it is (rule 1).
 * Call it on blur, or before the value is read.
 * @param {{ value: string }} box  the input element
 * @returns {string}
 */
export function settleClockBox(box) {
    const d = digitsOf(box.value);
    const seen = boxes.get(box);
    // Never typed in: nothing was deleted. Set by the page since it was last typed in: the safe reading.
    const edited = seen === undefined ? false : (seen.last === d ? seen.edited : d.length === 3);
    if (keepsAsLeft(box.value, d, edited)) return asLeft(box.value);
    return finaliseClockInput(box.value, { edited });
}

/**
 * What a box's SETTLED text is: a time to take, nothing, an unfinished edit (`asLeft`'s "6:30", "22:3" — what is
 * left of a time, never guessed at), or no time at all ("25:00", "9am"). Pure. @param {string} text
 * @returns {'time'|'empty'|'unfinished'|'not-a-time'}
 */
export function clockTextStatus(text) {
    const t = String(text ?? '').trim();
    if (!t) return 'empty';
    if (isClockTime(t)) return 'time';
    // The shape of a time with a digit missing: an edit the member has not finished. Four digits are a whole
    // time's worth, with or without the colon, so "9999" or "25:00" is not a time, never an edit in progress.
    return /^\d{0,2}:?\d{0,2}$/.test(t) && t.replace(':', '').length < 4 ? 'unfinished' : 'not-a-time';
}

/**
 * THE question a screen asks a text clock box when it is left: settle it (`settleClockBox`), then say what it holds.
 * `value` is the time to TAKE — `HH:MM`, or `''` for anything else; `shown` is what the box should now show (the
 * settled text, an unfinished edit as the member left it); `status` says which, for the screen's own words.
 * @param {{ value: string }} box
 * @returns {{ status: 'time'|'empty'|'unfinished'|'not-a-time', value: string, shown: string }}
 */
export function readClockBox(box) {
    const shown = settleClockBox(box).trim();
    const status = clockTextStatus(shown);
    return { status, value: status === 'time' ? shown : '', shown };
}

/** What is wrong with a FILLED-IN pair of clock times, or `''` — the ONE rule a Shift's times and an
 *  Other day's share (`composeTimedValue` here, `composeOtherValue` in other-day.js; review, 21 Nov
 *  2026: the week grid's save had its own copy). Equal times are refused because a 0h shift PAYS as
 *  24h through the overnight wrap in the duration maths. @param {string} s @param {string} e @returns {string} */
export function timePairError(s, e) {
    if (!isClockTime(s) || !isClockTime(e)) return 'type each time as four figures on the 24-hour clock, like 07:00 or 22:30';
    return s === e ? 'start and end times are the same' : '';
}

/**
 * COMPOSE a timed value — a Shift's or an RDW's `HH:MM-HH:MM`. Both times are REQUIRED here; an Other
 * day's are optional (`composeOtherValue`), which is the one difference between the two writers.
 * @param {{ start?: string, end?: string }} f
 * @returns {{ value: string, error?: undefined } | { error: string, value?: undefined }}
 */
export function composeTimedValue(f) {
    const s = ((f && f.start) || '').trim();
    const e = ((f && f.end)   || '').trim();
    if (!s || !e) return { error: 'fill in the start and end time' };
    const bad = timePairError(s, e);
    return bad ? { error: bad } : { value: `${s}-${e}` };
}
