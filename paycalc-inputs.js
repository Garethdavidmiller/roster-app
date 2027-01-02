// @ts-check
// Pay-calculator form-field input helpers: they read the numbers a member types into the hours and figures fields, and
// own the live "= 7h 30m" hint and each box's own warning.
//
// They depend ONLY on the DOM and the imports below, never coordinator state, so they are unit-testable against a fake
// `document`. The event WIRING is paycalc-hours-inputs.js and the coordinator's.

import { parseSmartFloat, parseSmartFloatOrNull, parseAmountOrNull, moneyTextReads, moneyTextComplete } from './number-utils.js';
import { clampMinute, decimalToHM } from './paycalc-format.js';
import { taxCodeNotRecognised } from './paycalc-breakdown.js';
import { setStatus } from './status-text.js';
import { unreadNow } from './paycalc-store.js';
import { notSavedWhileUnread } from './paycalc-unread.js';

/** @param {string} id */
export const $ = id => document.getElementById(id);
/** Write an element's text, where the page has it. @param {string} id @param {string} text */
export const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
/** What each element was last given, and what the browser made of it. @type {WeakMap<Element, { html: string, became: string }>} */
const _given = new WeakMap();
/**
 * Write an element's markup only where it would change it. Every price draws the page, and a box merely LEFT prices it:
 * rebuilt between the press and the release of that very tap, Safari moved the page under the finger, and the card below
 * never opened (26 Dec 2026). Anything else that has changed the element since is written over, as before.
 * @param {Element} el @param {string} html
 */
export function setHtml(el, html) {
    const last = _given.get(el);
    if (last?.html === html && el.innerHTML === last.became) return;
    el.innerHTML = html;
    _given.set(el, { html, became: el.innerHTML });
}
/** Name a figure by its ROLE and year (`data-row`; paycalc-breakdown.js's header). @param {Element|null} el @param {string} key */
export const markRow = (el, key) => { if (typeof el?.setAttribute === 'function') el.setAttribute('data-row', key); };
/** A field a member types or picks in. @param {Element|null} el @returns {boolean} */
export const isFormField = el => !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

/** @param {string} id */
export function numVal(id) {
    // parseSmartFloat strips the smart minus and curly quotes an iOS keyboard inserts.
    return parseSmartFloat(/** @type {HTMLInputElement} */ (document.getElementById(id))?.value ?? '');
}

/** A percentage box ("3.6" or "3.6%"): its one trailing % is the box's own unit, never junk. @param {string} id */
export function pctVal(id) {
    return parseSmartFloat(String(/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '').replace(/%\s*$/, ''));
}

/** @param {string} id */
// Floors at zero: a typed "-5" would subtract pay. For hour/minute reads only, never a signed field.
export function intVal(id)    { return Math.max(0, parseInt(/** @type {HTMLInputElement} */ (document.getElementById(id))?.value ?? '') || 0); }

/**
 * Can an hours box's text be READ at all? Blank, a whole number, a decimal (point or comma) or a clock time ("7:30"),
 * and the shapes each passes through as it is typed ("7.", ".", "7:"), so nothing flashes on the way to a figure. PURE.
 *
 * ANYTHING ELSE IS UNREADABLE, AND PRICES NOTHING (owner decision). "7 30", "7h30", "1e3" and "-5" must never fall to
 * `parseInt`, which prices 7, 7, 1 and 0. Such a box adds no hours (its minutes box still reads), is stored as no
 * hours, keeps its text and says why under it (`paintHoursWarning`).
 * @param {string} raw the hours box's text
 * @returns {boolean}
 */
export function hoursTextReads(raw) {
  const s = String(raw ?? '').trim();
  return /^\d*(?:[.,]\d*)?$/.test(s) || /^\d*:\d{0,2}$/.test(s);
}

/** What an unreadable hours box says under it, in the Tax Code box's style. */
export const HOURS_UNREADABLE = '⚠ Hours need a number like 7, 7.5 or 7:30';

/** More hours than any row can hold in a payslip's four weeks: a clock time typed without its colon ("730"), or a decimal
 *  point missed. Said, never refused. */
export const TOO_MANY_HOURS = 100;
/**
 * What a row of too many hours says under it, or '' for a likely figure. A phone's number pad has no colon, so "730" is how
 * half past seven gets typed: read as it stands, it is 730 hours and thousands of pounds. PURE.
 * @param {string} raw the hours box's text @param {number} hours what the row comes to @returns {string}
 */
export function tooManyHoursWords(raw, hours) {
  if (hours < TOO_MANY_HOURS) return '';
  const clock = /^\s*(\d{1,2})([0-5]\d)\s*$/.exec(raw), h = clock ? +clock[1] : 0;
  const meant = !clock || !h || h > 23 ? 'Check it.' : `For ${h} hr${h === 1 ? '' : 's'}${+clock[2] ? ` ${+clock[2]} mins, use both boxes` : `, type ${h}`}.`;
  return `⚠ That’s ${Math.floor(hours).toLocaleString('en-GB')} hours in four weeks. ${meant}`;
}

/** The minutes box beside it, by the same rule: read whole or not at all, or "3O" is saved as 3 minutes. PURE.
 *  @param {string} raw @returns {boolean} */
export const minutesTextReads = raw => /^\d*$/.test(String(raw ?? '').trim());
export const MINUTES_UNREADABLE = '⚠ Minutes need a whole number, 0 to 59';

/**
 * What an hours box holding MORE than whole hours means, as hours + minutes, or null for whole hours or nothing. PURE.
 *  - a decimal: "7.5" or, from a decimal-comma keypad, "7,5" → 7h 30m;
 *  - a clock time: "7:30" → 7h 30m, minutes above 59 held at 59, as the minutes box holds them.
 * The ONE reader behind the price (`hmPair`), the live preview and the blur split, so the three cannot disagree.
 * @param {string} raw the hours box's text
 * @returns {{ h: number, m: number } | null}
 */
export function hoursTextToHM(raw) {
  const s = String(raw ?? '').trim();
  if (!hoursTextReads(s)) return null;   // "7.5.3" is not 7h 30m
  // A separator alone (".") or with nothing after it ("8.", "8:") is a figure not yet typed. Read as 0h 0m or 8h 0m it
  // would REPLACE the minutes box, losing the minutes already there.
  if (!/\d/.test(s)) return null;
  if (/[.,:]$/.test(s)) return null;
  const clock = /^(\d*):(\d{0,2})$/.exec(s);
  if (clock) return clock[1] || clock[2] ? { h: parseInt(clock[1] || '0', 10), m: clampMinute(parseInt(clock[2] || '0', 10)) } : null;
  // An hours figure has no thousands, so a comma is only ever a decimal comma.
  return /[.,]/.test(s) ? decimalToHM(Math.max(0, parseSmartFloat(s.replace(',', '.')))) : null;
}

/**
 * An hours/minutes pair as whole hours + minutes. A decimal or clock time still in the hours box is read as the blur
 * split will write it, the minutes box REPLACED; otherwise "7.5" prices and saves 7h. An unreadable hours box gives NO
 * hours, never `parseInt`'s truncation, and its minutes box still reads; an unreadable minutes box gives no minutes. The ONE reader for the price and the stored
 * figure (paycalc-form-data.js).
 * @param {string} hId @param {string} mId
 * @returns {{ h: number, m: number }}
 */
export function hmPair(hId, mId) {
  const raw = /** @type {HTMLInputElement} */ (document.getElementById(hId))?.value ?? '';
  const hm = hoursTextToHM(raw);
  const mins = /** @type {HTMLInputElement} */ (document.getElementById(mId))?.value ?? '';
  return hm ?? { h: hoursTextReads(raw) ? intVal(hId) : 0, m: minutesTextReads(mins) ? intVal(mId) : 0 };
}

/**
 * Does this row SAY NONE: a typed 0, and no hours or minutes? A blank row says nothing: the calendar may suggest a figure for it (owner). Nor does "00" alone
 * in the minutes, which is the page's own way of writing none and never somebody's.
 * @param {string} hId @param {string} mId
 * @returns {boolean}
 */
export function saysNone(hId, mId) {
  const [hours, minutes] = [hId, mId].map(id => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value.trim() ?? '');
  const { h, m } = hmPair(hId, mId);
  return !h && !m && hoursTextReads(hours) && minutesTextReads(minutes) && (/\d/.test(hours) || minutes === '0');
}

/** @param {string} hId @param {string} mId */
export function hhmmDec(hId, mId) { const { h, m } = hmPair(hId, mId); return h + m / 60; }

/** @param {string} mId */
export function clampMins(mId) {
  const el = /** @type {HTMLInputElement|null} */ (document.getElementById(mId));
  if (!el) return;
  const v  = parseInt(el.value);
  if (isNaN(v)) return;
  const c = clampMinute(v);
  if (c !== v) el.value = String(c); // only when out of range (preserves a typed "05")
}

// The live decimal hint beneath an hours pair, created on first need. Null if the markup is missing.
/** @param {string} hId @param {boolean} make */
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
 * The Decimal Hours Converter's answer: "7 hrs 30 mins", "15 mins", "7 hrs", or "–" when there is nothing usable. PURE.
 *
 * `parseSmartFloatOrNull`, not `parseSmartFloat`, which floors a blank box to 0 and would answer "0 mins" to nothing.
 * It answers ONLY for a plain number or a clock time under 60 minutes: the parser alone stops at the first character it
 * cannot use, so "7:30" would read "7 hrs" and "1e3" "1000 hrs".
 * @param {string} raw the box's text
 * @returns {string}
 */
export function decimalHoursText(raw) {
  const s = String(raw ?? '').trim();
  const clock = /^(\d*):(\d{1,2})$/.exec(s);
  const hm = clock ? (+clock[2] < 60 ? { h: +(clock[1] || 0), m: +clock[2] } : null)
    : /^(\d+[.,]?\d*|[.,]\d+)$/.test(s)
      ? decimalToHM(/** @type {number} */ (parseSmartFloatOrNull(s.replace(',', '.'))))   // "7," is 7
      : null;
  if (!hm) return '–';
  const hrs = `${hm.h} hr${hm.h !== 1 ? 's' : ''}`;
  const mins = `${hm.m} min${hm.m !== 1 ? 's' : ''}`;
  if (hm.h === 0) return mins;
  if (hm.m === 0) return hrs;
  return `${hrs} ${mins}`;
}

// Live preview WHILE a decimal is typed, so the on-blur split is visible rather than silent.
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
 * The Tax Code box's own warning, for a code `computeTax` does not recognise, in `taxCodeNotRecognised`'s words. Built
 * on first need and named by the box's `aria-describedby`, so a screen reader hears it on returning to the box.
 *
 * HELD BACK WHILE THE BOX HAS FOCUS: every code passes through unrecognised shapes on the way ("1257" before "1257L").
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
    _paintFault(input, warn, show);
}

/**
 * A box whose text cannot be used, and its line: the box is marked at fault (`aria-invalid`, which shared-base.css draws)
 * and the line takes the error's ink. A line that only asks the member to CHECK a figure it has used (`#satWarn`,
 * `#pensionWarn`) never comes here, and stays the caution's orange, as does a usable figure not kept (`fault` false).
 * @param {Element} input @param {Element} warn @param {boolean} show @param {boolean} [fault]
 */
function _paintFault(input, warn, show, fault = show) {
    if (fault) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    warn.classList.toggle('is-fault', fault);
    warn.classList.toggle('show', show);
}

/**
 * An hours box's own warning while its text cannot be read, or reads as too many (`tooManyHoursWords`), built like the Tax Code box's. Shown AS IT IS TYPED: no
 * figure passes through an unreadable shape on its way to a readable one.
 *
 * It shares the row's `.h-info` with Saturday's contracted-hours cap (`#satWarn`). The two are never up together: an
 * unreadable box adds no hours, so the cap cannot hold.
 *
 * Painted before every price, so a payslip loaded, cleared or filled over a box takes its line down with it. Writes
 * only on a change, so a screen reader hears it once.
 * @param {string} hId the hours box's id; or its minutes box's, with the reader and the words that are the minutes' own
 * @param {(raw: string) => boolean} [reads] @param {string} [words]
 * @returns {void}
 */
export function paintHoursWarning(hId, reads = hoursTextReads, words = HOURS_UNREADABLE) {
  const input = document.getElementById(hId);
  if (!input) return;
  const text = /** @type {HTMLInputElement} */ (input).value, fault = !reads(text);
  // Saturday has its own cap and words; the minutes box is spoken for by its hours box.
  const high = fault || reads !== hoursTextReads || hId === 'satH' ? '' : tooManyHoursWords(text, hhmmDec(hId, hId.replace(/H$/, 'M')));
  const show = fault || !!high, say = fault ? words : high;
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
  if (show === warn.classList.contains('show') && (!show || warn.textContent === say)) return;
  if (show) setStatus(warn, say);
  else warn.textContent = '';
  _paintFault(input, warn, show, fault);
}

/**
 * Every box a member types MONEY into. Each is read whole or not at all (`parseSmartFloat`), so "12abc" or "1e6" prices
 * and stores nothing, and the box says why. Not here: the premium card's two Taxable Pay boxes, which say their own on
 * commit (paycalc-card-inputs.js), and the Pay rise % box (`pctVal`). paycalc-money-boxes.test.mjs holds this list to
 * paycalc.html.
 */
export const MONEY_BOXES = Object.freeze(['pensionAmt', 'otherAdj', 'ytdPay', 'ytdTax', 'hppExactAmt', 'hppNextExactAmt', 'priorHppActualInput', 'hppBeforeIn',
  'oldRate', 'newRateInput', 'oldLondon', 'newLondon', 'bpManualAmt']);

/** What an unreadable money box says under it, in the hours boxes' style. */
export const MONEY_UNREADABLE = '⚠ Type an amount in pounds and pence, for example 1,234.56';
/** …and one that reads, but for its minus. */
export const MONEY_NO_MINUS = '⚠ Type the amount without a minus sign';

/** What a money box carries from the moment it is LEFT until it is typed in again. */
export const MONEY_LEFT_ATTR = 'data-money-left';

/** Mark a box whose figure the device did not keep, UNTIL A SAVE OF IT READS BACK. Typing never ends it: the same figure
 *  typed again fires no `change`, so with the mark gone nothing would save it and nothing would say so.
 *  @param {HTMLInputElement} input @param {boolean} kept */
export function markMoneyKept(input, kept) {
  if (!kept) input.dataset.notKept = '1'; else delete input.dataset?.notKept;
}
/** What is said under such a box NOW: the write gate's own words while something has to load first. @returns {string} */
export const notKeptLine = () => { const part = unreadNow(); return part ? notSavedWhileUnread(part) : '⚠ Not saved — this device didn’t keep it. Try again.'; };

/**
 * Is this money box's text unreadable IN ITS STATE? While it is typed in, the shapes on the way to a figure read; once
 * left, only a finished figure or a blank does, so a "." left in a box is said under it, never taken as "no figure"
 * (which would DELETE a confirmed premium). PURE but for the box it is given.
 * @param {HTMLInputElement} input @returns {boolean}
 */
function moneyBoxUnread(input) {
  // A box nobody is typing in counts as left though no `change` fired: a figure restored on load.
  const left = input.getAttribute(MONEY_LEFT_ATTR) === '1' || input.ownerDocument?.activeElement !== input;
  return left ? !moneyTextComplete(input.value) : !moneyTextReads(input.value);
}

/**
 * Mark a money box LEFT on `change` and typed-in again on its next `input`, then paint its warning. In the CAPTURE
 * phase, so the mark is in place before the box's own handlers re-price the page; focus cannot say, because `change`
 * fires while the box still holds it. Wired once, by the page.
 * @param {Document} doc @param {readonly string[]} ids the money boxes (MONEY_BOXES) @returns {void}
 */
export function wireMoneyBoxesLeft(doc, ids) {
  const mark = (/** @type {Event} */ e, /** @type {boolean} */ left) => {
    const box = /** @type {HTMLInputElement|null} */ (e.target);
    if (!box || !ids.includes(box.id)) return;
    if (left) box.setAttribute(MONEY_LEFT_ATTR, '1');
    else box.removeAttribute(MONEY_LEFT_ATTR);
    paintMoneyWarning(box.id);
  };
  doc.addEventListener('change', (e) => mark(e, true), true);
  doc.addEventListener('input', (e) => mark(e, false), true);
}

/**
 * A money box's own warning while its text cannot be read (`paintHoursWarning`'s recipe) or the device has not kept its
 * figure (`markMoneyKept`, no fault of the box's). Writes only when the words change, so a screen reader hears each once.
 * @param {string} id the money box's id
 * @returns {void}
 */
export function paintMoneyWarning(id) {
  const input = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
  if (!input) return;
  const unread = moneyBoxUnread(input), notKept = !unread && input.dataset?.notKept ? notKeptLine() : '';
  const show = unread || !!notKept;
  const wid = `${id}Unreadable`;
  let warn = document.getElementById(wid);
  if (!warn) {
    if (!show) return;
    warn = document.createElement('div');
    warn.id = wid;
    warn.className = 'val-warn';
    warn.setAttribute('role', 'status');
    // Under its £ box, or under the whole row where it is one of two (back pay's Old → New), never between them.
    const pfx = input.closest('.pfx'), pair = pfx?.parentElement?.closest('.field-pair');
    (pair && pair === pfx?.parentElement ? pair : pfx ?? input).after(warn);
    const named = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    input.setAttribute('aria-describedby', [...named, wid].join(' '));
  }
  const minus = unread && parseSmartFloatOrNull(input.value) != null && parseAmountOrNull(input.value) == null;
  const words = notKept || (minus ? MONEY_NO_MINUS : MONEY_UNREADABLE);
  if (show === warn.classList.contains('show') && (!show || warn.textContent === words)) return;
  if (show) setStatus(warn, words);
  else warn.textContent = '';
  _paintFault(input, warn, show, unread);
}

/**
 * Let go of the field being typed in, so whatever it does on leaving (a `change` commit, the "7.5" split) happens NOW,
 * while the page is still on the payslip it was typed for. Only a field: a focused button keeps its focus. Also called
 * when the page is hidden: the prior-year premium commits only on `change`, so a figure typed and swiped away from
 * would be lost.
 * @returns {void}
 */
export function commitFocusedField() {
  const f = /** @type {HTMLElement|null} */ (document.activeElement);
  if (isFormField(f)) /** @type {HTMLElement} */ (f).blur();
}

/**
 * Wire an element so its action fires on iOS even when tapping it dismisses the soft keyboard.
 *
 * THE FAILURE: tapping a button while a field is focused makes iOS dismiss the keyboard first, and the viewport shift
 * cancels the `click`. `touchend` fires BEFORE that, so touch acts from there, with `click` kept for mouse, keyboard
 * and assistive tech.
 *
 * Two guards, both load-bearing:
 *  - `preventDefault()` on the touchend (passive:false: iOS defaults it to passive) suppresses the synthesised click,
 *    and a TIME WINDOW covers browsers that send one anyway. Never a sticky boolean: that click often never arrives,
 *    and the flag would swallow the next genuine click or Enter.
 *  - A movement gate: a scroll flick can begin and END on the full-width fill rows, and "Replace with calendar values"
 *    is destructive. A touch that moved past the slop, or was ever multi-finger, is not a tap.
 *
 * `releaseFocus`: that `preventDefault()` ALSO cancels the tap's move of focus, so a field that commits only on
 * `change` would commit after the page had moved to another payslip. With it, the field is let go of first. For
 * navigation, the peer stepper, Save and the take-home bar; NOT the ± sign button, whose field is still being typed in,
 * nor the calendar fill, which leaves the keyboard where it was.
 *
 * @param {HTMLElement} el
 * @param {(e: Event) => void} action  receives the triggering event, so delegated callers can read `e.target`
 * @param {{ releaseFocus?: boolean }} [opts]
 */
export function wireIosTap(el, action, { releaseFocus = false } = {}) {
  const SLOP = 12;
  /** How long a synthesised click may trail its touch. Too long drops a double-tap, which nothing here uses; too short
   *  runs the action twice on one tap. */
  const CLICK_ECHO_MS = 700;
  let sx = 0, sy = 0, moved = false, lastTouchActivation = 0;
  // A DISABLED CONTROL MUST NOT ACT: the browser suppresses `click` on a disabled button but NOT touch events. Checked
  // at EVENT time, because consumers toggle `disabled` while the page is open.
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
    // Only an echo of the touch just handled is suppressed; a later click is a real one and always runs.
    if (Date.now() - lastTouchActivation < CLICK_ECHO_MS) { lastTouchActivation = 0; return; }
    if (inert()) return;
    action(e);
  });
}
