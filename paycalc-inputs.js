// @ts-check
// Pay-calculator form-field input helpers, extracted from paycalc-app.js. They read/normalise the numbers a
// member types into the hours & figures fields, and own the live "= 7h 30m" decimal-conversion hint and the
// Tax Code box's warning.
//
// They depend ONLY on the DOM (`document`) plus the helpers imported below — NO coordinator closure state —
// so they are unit-testable in Node against a fake `document` (paycalc-inputs.test.mjs). The event WIRING
// that USES them (autoDecimalHours, onHhMm) stays in the coordinator, because it closes over
// calculate()/autosave()/period state.

import { parseSmartFloat, parseSmartFloatOrNull, moneyTextReads, moneyTextComplete } from './number-utils.js';
import { clampMinute, decimalToHM } from './paycalc-format.js';
import { taxCodeNotRecognised } from './paycalc-breakdown.js';
import { setStatus } from './status-text.js';

/** @param {string} id */
export function numVal(id) {
    // iOS keyboards can insert smart hyphens/minus and curly quotes; parseSmartFloat
    // strips them so parseFloat doesn't silently return NaN on otherwise-valid input.
    return parseSmartFloat(/** @type {HTMLInputElement} */ (document.getElementById(id))?.value ?? '');
}

/** A percentage box ("3.6" or "3.6%"): its one trailing % is the box's own unit, never junk. @param {string} id */
export function pctVal(id) {
    return parseSmartFloat(String(/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '').replace(/%\s*$/, ''));
}

/** @param {string} id */
// Floors at zero: on desktop the numeric field accepts a typed/pasted "-5", which would otherwise subtract
// pay. Used only for hour/minute reads (hhmmDec) — never a signed field.
export function intVal(id)    { return Math.max(0, parseInt(/** @type {HTMLInputElement} */ (document.getElementById(id))?.value ?? '') || 0); }

/**
 * Can an hours box's text be READ at all? Blank, a whole number, a decimal (point or comma) or a clock time
 * ("7:30") — and the shapes each passes through as it is typed ("7.", ".", "7:"), so nothing flashes a warning
 * on the way to a figure. PURE.
 *
 * ANYTHING ELSE IS UNREADABLE, AND PRICES NOTHING (owner's call O2 on the shell audit, 16 Dec 2026). "7 30",
 * "7h30", "1e3" and "-5" fell to `parseInt`, which priced and stored 7, 7, 1 and 0 while the box went on showing
 * the text — what was priced and what was seen disagreed, with no preview and no split. Now such a box adds no
 * hours (its minutes box still reads), is stored as no hours, keeps its text untruncated, and says why under it
 * (`paintHoursWarning`) until it reads.
 * @param {string} raw the hours box's text
 * @returns {boolean}
 */
export function hoursTextReads(raw) {
  const s = String(raw ?? '').trim();
  return /^\d*(?:[.,]\d*)?$/.test(s) || /^\d*:\d{0,2}$/.test(s);
}

/** What an unreadable hours box says under it, in the Tax Code box's style. */
export const HOURS_UNREADABLE = '⚠ Hours need a number like 7, 7.5 or 7:30';

/**
 * What an hours box holding MORE than whole hours means, as hours + minutes — or null for whole hours or
 * nothing, which the box's own integer read handles. PURE. Two shapes:
 *  - a decimal, "7.5" → 7h 30m — and with a decimal COMMA, "7,5", which a decimal-comma region's
 *    keypad offers (how a bare ",5" parses is `parseSmartFloat`'s rule);
 *  - a clock time, "7:30" → 7h 30m: the box is text, so a desk keyboard can type one, and `parseInt`
 *    stopped at the colon (priced and saved as 7h while still reading "7:30"). Minutes above 59 are
 *    held at 59, as the minutes box holds them.
 * The ONE reader behind the price (`hmPair`), the live "= 7h 30m" preview and the blur split, so what is
 * priced, what is stored and what the member sees afterwards cannot disagree.
 * @param {string} raw the hours box's text
 * @returns {{ h: number, m: number } | null}
 */
export function hoursTextToHM(raw) {
  const s = String(raw ?? '').trim();
  if (!hoursTextReads(s)) return null;   // "7.5.3" is not 7h 30m: an unreadable box prices nothing (hmPair)
  // A separator alone ("." or ",", a slip on the decimal keypad) is a figure not yet typed, not 0h 0m: read as
  // 0h 0m it REPLACED the minutes box, so a saved 0h 30m lost its 30 minutes on the blur split.
  if (!/\d/.test(s)) return null;
  const clock = /^(\d*):(\d{0,2})$/.exec(s);
  if (clock) return clock[1] || clock[2] ? { h: parseInt(clock[1] || '0', 10), m: clampMinute(parseInt(clock[2] || '0', 10)) } : null;
  // An hours figure has no thousands, so a comma here is only ever a decimal comma — read as a point. The
  // shared parser holds a TRAILING comma ("7,") as unfinished money and answers 0, which priced and saved 0h.
  return /[.,]/.test(s) ? decimalToHM(Math.max(0, parseSmartFloat(s.replace(',', '.')))) : null;
}

/**
 * An hours/minutes pair as whole hours + minutes, reading a DECIMAL or a clock time still in the hours box
 * the way the blur split (`autoDecimalHours`) will write it (`hoursTextToHM`), the minutes box REPLACED —
 * otherwise "7.5" priced 7h live, and any autosave while the field was focused stored 7h. An hours box that
 * cannot be read (`hoursTextReads`) gives NO hours — never `parseInt`'s truncation — and the minutes box reads
 * as it always does. The ONE reader for the price and the stored figure (paycalc-form-data.js), so the two
 * agree on an unreadable box too.
 * @param {string} hId @param {string} mId
 * @returns {{ h: number, m: number }}
 */
export function hmPair(hId, mId) {
  const raw = /** @type {HTMLInputElement} */ (document.getElementById(hId))?.value ?? '';
  const hm = hoursTextToHM(raw);
  return hm ?? { h: hoursTextReads(raw) ? intVal(hId) : 0, m: intVal(mId) };
}

/**
 * @param {string} hId
 * @param {string} mId
 */
export function hhmmDec(hId, mId) { const { h, m } = hmPair(hId, mId); return h + m / 60; }

/** @param {string} mId */
export function clampMins(mId) {
  const el = /** @type {HTMLInputElement|null} */ (document.getElementById(mId));
  if (!el) return;
  const v  = parseInt(el.value);
  if (isNaN(v)) return;
  const c = clampMinute(v);
  if (c !== v) el.value = String(c); // only rewrite when out of range (preserves a typed "05")
}

// Find (or lazily create) the live decimal-conversion hint that sits beneath an
// hours field's hrs:mins pair. Returns null if the field/markup is missing.
/**
 * @param {string} hId
 * @param {boolean} make
 */
export function _decHintEl(hId, make) {
  const wrap = document.getElementById(hId)?.closest('.hhmm-wrap');
  if (!wrap) return null;
  const col = wrap.parentElement;
  if (!col) return null;
  let hint = col.querySelector('.hhmm-dec-hint');
  if (!hint && make) {
    hint = document.createElement('div');
    hint.className = 'hhmm-dec-hint';
    hint.setAttribute('aria-hidden', 'true');
    col.appendChild(hint);
  }
  return hint;
}

/**
 * The Decimal Hours Converter's answer for what the member typed: "7 hrs 30 mins", "15 mins", "7 hrs", or "–"
 * when there is nothing usable to convert. PURE.
 *
 * A decimal COMMA is a decimal point here too, as in every other figure box on the page (a decimal-comma
 * region's keypad offers ","). `parseSmartFloatOrNull`, not `parseSmartFloat`: that one floors a blank or
 * unreadable box to 0, and the card would answer "0 mins" to a question nobody had asked yet.
 *
 * It answers ONLY for what it can read whole: a plain number, or a clock time. The parser alone stops at the
 * first character it cannot use, so it would answer "7 hrs" to "7:30" and "1000 hrs" to "1e3". A clock time
 * with 60 minutes or more is not one, and answers "–".
 * @param {string} raw the box's text
 * @returns {string}
 */
export function decimalHoursText(raw) {
  const s = String(raw ?? '').trim();
  const clock = /^(\d*):(\d{1,2})$/.exec(s);
  const hm = clock ? (+clock[2] < 60 ? { h: +(clock[1] || 0), m: +clock[2] } : null)
    : /^(\d+[.,]?\d*|[.,]\d+)$/.test(s)
      ? decimalToHM(/** @type {number} */ (parseSmartFloatOrNull(s.replace(',', '.'))))   // "7," is 7, as in hoursTextToHM; paycalc-format.js (60→next-hour guard)
      : null;
  if (!hm) return '–';
  const hrs = `${hm.h} hr${hm.h !== 1 ? 's' : ''}`;
  const mins = `${hm.m} min${hm.m !== 1 ? 's' : ''}`;
  if (hm.h === 0) return mins;
  if (hm.m === 0) return hrs;
  return `${hrs} ${mins}`;
}

// Live "= 7h 30m" preview shown WHILE a decimal (or a clock time) is being typed, so the on-blur
// split is a visible transformation rather than a silent one (trust on a pay form).
/** @param {string} hId */
export function decPreview(hId) {
  const hm = hoursTextToHM(/** @type {HTMLInputElement} */ (document.getElementById(hId)).value);
  if (hm) {
    const hint = /** @type {HTMLElement | null} */ (_decHintEl(hId, true));
    if (hint) { hint.textContent = `= ${hm.h}h ${String(hm.m).padStart(2, '0')}m`; hint.hidden = false; }
  } else {
    const hint = /** @type {HTMLElement | null} */ (_decHintEl(hId, false));
    if (hint) hint.hidden = true;
  }
}

/**
 * The Tax Code box's own warning, for a code `computeTax` does not recognise: said where the code is typed,
 * as the Income Tax row says it under the figure, in `taxCodeNotRecognised`'s words. Built on first need (the
 * box's markup has no slot for it) and named by the box's `aria-describedby`, so a screen reader hears it on
 * returning to the box.
 *
 * HELD BACK WHILE THE BOX HAS FOCUS: every code passes through unrecognised shapes on the way ("1257" before
 * "1257L"), and a red line flashing at each keystroke is noise. It appears once the member leaves the box,
 * which the coordinator recalculates on.
 * @param {{ code: string, recognised: boolean }} s  `computeTax`'s `code` and `recognised`
 * @returns {void}
 */
export function paintTaxCodeWarning({ code, recognised }) {
    const input = document.getElementById('taxCode');
    if (!input) return;
    const show = !recognised && document.activeElement !== input;
    let warn = document.getElementById('taxCodeWarn');
    if (!warn) {
        if (!show) return;
        warn = document.createElement('div');
        warn.id = 'taxCodeWarn';
        warn.className = 'val-warn';
        warn.setAttribute('role', 'status');
        (input.closest('.field') ?? input.parentElement)?.append(warn);
        input.setAttribute('aria-describedby', 'taxCodeWarn');
    }
    if (show) setStatus(warn, taxCodeNotRecognised(code).field);
    else warn.textContent = '';
    warn.classList.toggle('show', show);
}

/**
 * An hours box's own warning while its text cannot be read (`hoursTextReads`): said under the row the box is in,
 * in the Tax Code box's style (`paintTaxCodeWarning`) — a `.val-warn` built on first need, a status region, and
 * named by the box's `aria-describedby`. Shown AS IT IS TYPED, unlike the tax code's: no figure passes through
 * an unreadable shape on its way to a readable one, so the line never flashes for a figure being typed.
 *
 * It sits in the row's `.h-info`, beside Saturday's contracted-hours cap (`#satWarn`), in the same grid cell
 * (paycalc-fields.css → `.hours-row .val-warn`). The two are never up together: an unreadable box adds no hours,
 * so the cap's ⚠ (more hours than contracted) cannot hold while this one does.
 *
 * Painted by the coordinator before every price (paycalc-app.js → `calculate`), so a payslip loaded, cleared or
 * filled over a box takes its line down with it. Writes only on a change, so a screen reader hears it once.
 * @param {string} hId the hours box's id
 * @returns {void}
 */
export function paintHoursWarning(hId) {
  const input = document.getElementById(hId);
  if (!input) return;
  const show = !hoursTextReads(/** @type {HTMLInputElement} */ (input).value);
  const id = `${hId}Unreadable`;
  let warn = document.getElementById(id);
  if (!warn) {
    if (!show) return;
    warn = document.createElement('div');
    warn.id = id;
    warn.className = 'val-warn';
    warn.setAttribute('role', 'status');
    (input.closest('.hours-row')?.querySelector('.h-info') ?? input.parentElement)?.append(warn);
    const named = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    input.setAttribute('aria-describedby', [...named, id].join(' '));
  }
  if (show === warn.classList.contains('show')) return;
  if (show) setStatus(warn, HOURS_UNREADABLE);
  else warn.textContent = '';
  warn.classList.toggle('show', show);
}

/**
 * Every box a member types MONEY into (polish pass 1, 19 Dec 2026). Each is read whole or not at all
 * (number-utils.js → `parseSmartFloat`), so "12abc" or "1e6" prices and stores nothing, and the box says why under it
 * (`paintMoneyWarning`). Not here: the premium card's two Taxable Pay boxes, which say their own on commit
 * (paycalc-card-inputs.js → 'invalid'), and the Pay rise % box (`pctVal`). paycalc-money-boxes.test.mjs holds this
 * list to every money box in paycalc.html.
 */
export const MONEY_BOXES = Object.freeze(['pensionAmt', 'otherAdj', 'actualNetInput', 'actualGrossInput', 'actualPensionInput',
  'actualTaxInput', 'actualNiInput', 'ytdPay', 'ytdTax', 'hppExactAmt', 'hppNextExactAmt', 'priorHppActualInput',
  'oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpManualAmt']);

/** What an unreadable money box says under it, in the hours boxes' style. */
export const MONEY_UNREADABLE = '⚠ Type an amount in pounds and pence, for example 1,234.56';

/** The attribute a money box carries from the moment it is LEFT until it is typed in again (`wireMoneyBoxesLeft`). */
export const MONEY_LEFT_ATTR = 'data-money-left';

/**
 * Is this money box's text unreadable IN ITS STATE? While it is typed in, the shapes on the way to a figure read
 * (`moneyTextReads`); once it has been left, only a finished figure or a blank does (`moneyTextComplete`) — so a
 * "." left in a box is said under it, never quietly taken as "no figure" (an outside review of v30.19, 20 Dec 2026:
 * a confirmed premium was DELETED that way). PURE but for the box it is given.
 * @param {HTMLInputElement} input @returns {boolean}
 */
export function moneyBoxUnread(input) {
  // A box nobody is typing in has been left too, though no `change` said so: a figure restored on load ("." saved
  // mid-typing) was otherwise never warned about.
  const left = input.getAttribute(MONEY_LEFT_ATTR) === '1' || input.ownerDocument?.activeElement !== input;
  return left ? !moneyTextComplete(input.value) : !moneyTextReads(input.value);
}

/**
 * Mark a money box LEFT when its `change` fires, and typed-in again on its next `input`, then paint its warning.
 * Both in the CAPTURE phase, so the mark is in place before any of the box's own handlers re-price the page —
 * `change` fires while the box still holds focus, so focus cannot say whether it was left. Wired once, by the page.
 * @param {Document} doc @param {readonly string[]} ids the money boxes (MONEY_BOXES) @returns {void}
 */
export function wireMoneyBoxesLeft(doc, ids) {
  const mark = (/** @type {Event} */ e, /** @type {boolean} */ left) => {
    const box = /** @type {HTMLInputElement|null} */ (e.target);
    if (!box || !ids.includes(box.id)) return;
    if (left) box.setAttribute(MONEY_LEFT_ATTR, '1'); else box.removeAttribute(MONEY_LEFT_ATTR);
    paintMoneyWarning(box.id);
  };
  doc.addEventListener('change', (e) => mark(e, true), true);
  doc.addEventListener('input', (e) => mark(e, false), true);
}

/**
 * A money box's own warning while its text cannot be read (`moneyBoxUnread`): `paintHoursWarning`'s recipe — a
 * `.val-warn` status region built on first need, named by the box's `aria-describedby`, the box `aria-invalid` —
 * under the box's £ (or under a row of two boxes, so the row is not split). Shown as it is typed: no figure
 * passes through an unreadable shape on its way. Writes only on a change, so a screen reader hears it once.
 * @param {string} id the money box's id
 * @returns {void}
 */
export function paintMoneyWarning(id) {
  const input = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
  if (!input) return;
  const show = moneyBoxUnread(input);
  const wid = `${id}Unreadable`;
  let warn = document.getElementById(wid);
  if (!warn) {
    if (!show) return;
    warn = document.createElement('div');
    warn.id = wid;
    warn.className = 'val-warn';
    warn.setAttribute('role', 'status');
    // Under its £ box; where the £ box is one of a ROW of two (back pay's Old → New), under the row, never between them.
    const pfx = input.closest('.pfx'), pair = pfx?.parentElement?.closest('.field-pair');
    (pair && pair === pfx?.parentElement ? pair : pfx ?? input).after(warn);
    const named = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    input.setAttribute('aria-describedby', [...named, wid].join(' '));
  }
  if (show === warn.classList.contains('show')) return;
  if (show) { setStatus(warn, MONEY_UNREADABLE); input.setAttribute('aria-invalid', 'true'); }
  else { warn.textContent = ''; input.removeAttribute('aria-invalid'); }
  warn.classList.toggle('show', show);
}

/**
 * Let go of the field being typed in, so whatever it does on leaving — a `change` handler, the "7.5" → 7h 30m
 * split — happens NOW, while the page is still on the payslip it was typed for. Only a field: a focused
 * button or bar keeps its focus. Used by `wireIosTap`'s `releaseFocus`, and by the coordinator when the page
 * is hidden: the prior-year Holiday Pay Premium commits only on `change`, so a figure typed and then swiped
 * away from was lost whenever the page did not come back.
 * @returns {void}
 */
export function commitFocusedField() {
  const f = /** @type {HTMLElement|null} */ (document.activeElement);
  if (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) f.blur();
}

/**
 * Wire an element so its action fires on iOS even when tapping it dismisses the soft keyboard.
 *
 * THE FAILURE: tapping a button while a number input is focused makes iOS dismiss the keyboard first, and the
 * viewport shift cancels the touch-to-click synthesis — `click` never fires, so on a form you type hours into
 * the button "doesn't always work". `touchend` fires BEFORE the dismissal, so the action runs from there on
 * touch devices, with `click` kept for mouse/keyboard/assistive tech.
 *
 * Two guards, both load-bearing:
 *  - `preventDefault()` on the touchend (registered passive:false — iOS defaults touchend to
 *    passive) suppresses the synthesised click where it WOULD have fired, so the action never runs
 *    twice; a TIME WINDOW covers browsers that synthesise one anyway. Not a sticky boolean cleared
 *    by the expected click: that click often never arrives, and the flag then swallowed the next
 *    genuine mouse click or keyboard Enter on a hybrid device. A synthesised click follows its touch
 *    within a few hundred milliseconds; anything later is a new gesture and must always work.
 *  - A movement gate: the fill controls are full-width rows a scroll flick can begin and END on,
 *    and "Replace with calendar values" is destructive. A touch that moved more than the slop, or
 *    was ever multi-finger, is a scroll, not a tap, and falls through to the browser.
 *
 * `releaseFocus`: the `preventDefault()` that stops the duplicate click ALSO cancels the tap's move of focus,
 * so the field keeps it — and a field that commits only on `change` (the prior-year Holiday Pay Premium)
 * commits LATER, after the action has moved the page to another payslip or tax year. With the option, the
 * touch path lets go of the field first (`commitFocusedField`), as a native tap would. For navigation, the
 * peer stepper, Save and the take-home bar; NOT for the ± sign button, whose own field the member is still
 * typing in, nor the calendar fill, which leaves the keyboard where it was.
 *
 * @param {HTMLElement} el
 * @param {(e: Event) => void} action  Receives the triggering event (touchend or click), so
 *   delegated callers can read `e.target`.
 * @param {{ releaseFocus?: boolean }} [opts]
 */
export function wireIosTap(el, action, { releaseFocus = false } = {}) {
  const SLOP = 12;
  /** How long a synthesised click may trail its touch. Generous — the cost of being too long is a
   *  deliberate second activation within the window being dropped (a double-tap, which nothing
   *  here does); the cost of being too short is running the action twice on one tap. */
  const CLICK_ECHO_MS = 700;
  let sx = 0, sy = 0, moved = false, lastTouchActivation = 0;
  // A DISABLED CONTROL MUST NOT ACT — on any path. The browser suppresses `click` on a disabled button but
  // NOT touch events, so the `touchend` route would fire a greyed-out button on a phone and not on a desktop.
  // Checked at EVENT time, not wiring time: every consumer toggles `disabled` while the page is open.
  const inert = () => /** @type {any} */ (el).disabled === true
      || el.getAttribute?.('aria-disabled') === 'true';
  el.addEventListener('touchstart', (e) => {
    const te = /** @type {TouchEvent} */ (e);
    if (te.touches.length !== 1) { moved = true; return; }
    moved = false; sx = te.touches[0].clientX; sy = te.touches[0].clientY;
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    const t = /** @type {TouchEvent} */ (e).touches[0];
    if (!t || Math.abs(t.clientX - sx) > SLOP || Math.abs(t.clientY - sy) > SLOP) moved = true;
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (moved || inert()) return;
    e.preventDefault();
    lastTouchActivation = Date.now();
    if (releaseFocus) commitFocusedField();   // BEFORE the action: the field commits where it was typed
    action(e);
  }, { passive: false });
  el.addEventListener('click', (e) => {
    // Only an echo of the touch we just handled is suppressed. A click arriving later is a real
    // one — from a mouse, a keyboard, or assistive tech — and always runs.
    if (Date.now() - lastTouchActivation < CLICK_ECHO_MS) { lastTouchActivation = 0; return; }
    if (inert()) return;
    action(e);
  });
}
