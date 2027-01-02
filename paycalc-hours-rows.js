// @ts-check
/**
 * paycalc-hours-rows.js — THE SEVEN HOURS ROWS OF THE PAYSLIP ON SCREEN: what each holds, and whose it is, the calendar's or the member's.
 *
 * Owns: the rows' fourteen boxes (every read of them and every write), whose each row is, the marks that show it, the line under a box that cannot be
 *   read, and the note kept beside a saved payslip so that whose each was can be told again when it is next opened.
 * Does NOT own: how text becomes a figure (paycalc-inputs.js), what the calendar says (paycalc-roster-suggestions.js), when a row is filled or emptied
 *   (paycalc-roster-hint.js), when a payslip is saved (paycalc-payslip-saving.js), or what listens to the boxes (paycalc-hours-inputs.js).
 *
 * WHY ONE FILE. The boxes ARE the record: a copy kept behind them would be a second one to disagree with them. Ten files each read or wrote the two boxes
 * for themselves, and a figure is both: 30 minutes of a deleted 7h 30m stood beside a 9 typed over the calendar's 8h, and were paid (2 Jan 2027). Nobody
 * asks for a box here. They ask for a row, and get, or give, the whole of it.
 *
 * ── THE RULES ──
 * 1. A ROW IS ONE FIGURE, hours and minutes together, with one owner. Never half of each. Whatever the page writes goes in by `_put`, both boxes at once; only
 *    what follows a keystroke (the minutes taken off and put back, and held at 59) touches the minutes alone.
 * 2. THE GOLD SHOWS THE OWNER AND IS NEVER ASKED FOR IT. A calendar figure follows the calendar; a member's never moves. Told three ways (the gold on two
 *    boxes, a list of the rows typed in, and the note), it was told wrong wherever they disagreed (1 Jan 2027).
 * 3. A ROW TYPED IN, EMPTIED OR CLEARED is the member's for the rest of the visit, a blank one too, or a late calendar answer would fill it again:
 *    so through anything read again meanwhile. Left and opened again (`forgetOwners`), a blank row is the calendar's to suggest (v31.39).
 * 4. THE NOTE SPEAKS OF SAVED FIGURES. It is written after a save that landed, and nowhere else but the year's fill, which saves the two together
 *    (paycalc-year-card.js). It is believed of a row only where both its boxes show what it says.
 * 5. NO OTHER FILE THE APP SERVES reads or writes one of these boxes, or its marks (paycalc-hours-rows.test.mjs; and the browser tests, which make each box
 *    say who did: e2e/one-file-rule.js).
 */

import { lsGet } from './ls.js';
import { paySet } from './paycalc-store.js';
import { pcPrefix, readSavedPeriod } from './paycalc-migrations.js';
import { clampMinute, minutesFieldText, HM_PAIRS } from './paycalc-format.js';
import { hoursTextReads, hoursTextToHM, minutesTextReads, tooManyHoursWords, paintBoxWarning, HOURS_UNREADABLE, MINUTES_UNREADABLE } from './paycalc-inputs.js';

/** @typedef {'calendar'|'member'|null} RowOwner `null`: as the payslip was opened, a saved figure or a blank */

/** Each row's owner, by its HM_PAIRS `cat`. @type {Map<string, RowOwner>} */
const _owners = new Map();
const _box = (/** @type {string} */ id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id));
const _row = (/** @type {string} */ cat) => /** @type {typeof HM_PAIRS[number]} */ (HM_PAIRS.find(hm => hm.cat === cat));

// ── WHAT A ROW HOLDS ──

/** A row's two boxes, as they stand. @param {string} cat @returns {{ h: string, m: string }} */
export function rowText(cat) { const { hId, mId } = _row(cat); return { h: _box(hId)?.value ?? '', m: _box(mId)?.value ?? '' }; }

/** A whole number of hours or minutes, of text already found to read: a typed "-5" never is. @param {string} text */
const _whole = text => parseInt(text) || 0;

/**
 * A row as whole hours and minutes: the ONE reading behind the price and what is stored. A decimal or a clock time still in the hours box is read as leaving
 * the box will write it, the minutes REPLACED; otherwise "7.5" prices and saves 7h. An unreadable hours box gives NO hours, never `parseInt`'s
 * truncation, and its minutes box still reads; an unreadable minutes box gives no minutes.
 * @param {string} cat @returns {{ h: number, m: number }}
 */
export function rowFigure(cat) {
  const { h, m } = rowText(cat);
  return hoursTextToHM(h) ?? { h: hoursTextReads(h) ? _whole(h) : 0, m: minutesTextReads(m) ? _whole(m) : 0 };
}

/** …as decimal hours. @param {string} cat */
export function rowHours(cat) { const { h, m } = rowFigure(cat); return h + m / 60; }

/** Is there anything at all in the row? @param {string} cat */
export function rowHasText(cat) { const { h, m } = rowText(cat); return h.trim() !== '' || m.trim() !== ''; }

/**
 * Does the row SAY NONE: a typed 0, and no hours or minutes? A blank row says nothing: the calendar may suggest a figure for it (owner). Nor does "00" alone
 * in the minutes, which is the page's own way of writing none and never somebody's.
 * @param {string} cat @returns {boolean}
 */
export function rowSaysNone(cat) {
  const text = rowText(cat), hours = text.h.trim(), minutes = text.m.trim(), { h, m } = rowFigure(cat);
  return !h && !m && hoursTextReads(hours) && minutesTextReads(minutes) && (/\d/.test(hours) || minutes === '0');
}

/** Does any row come to any time at all? A typed 0 is none. */
export const anyRowHours = () => HM_PAIRS.some(({ cat }) => { const { h, m } = rowFigure(cat); return h > 0 || m > 0; });

// ── WHOSE IT IS ──

/** Say whose a row is now, and show it. @param {string} cat @param {RowOwner} owner */
export function giveRow(cat, owner) {
  _owners.set(cat, owner);
  _mark(cat, 'roster-suggested', owner === 'calendar');
}
/** @param {string} cat @param {string} mark @param {boolean} on */
function _mark(cat, mark, on) { const { hId, mId } = _row(cat); for (const id of [hId, mId]) _box(id)?.classList.toggle(mark, on); }

/** Is the figure in this row the calendar's? @param {string} cat */
export const isCalendars = cat => _owners.get(cat) === 'calendar';
/** Was this row typed in, emptied or cleared on this visit (rule 3)? @param {string} cat */
export const isTouched = cat => _owners.get(cat) === 'member';

/** Every row's owner, to be put back with the figures (`putOwners`). @returns {Map<string, RowOwner>} */
export const ownersNow = () => new Map(_owners);
/** @param {Map<string, RowOwner>} owners as `ownersNow` gave them */
export function putOwners(owners) { for (const { cat } of HM_PAIRS) giveRow(cat, owners.get(cat) ?? null); }

/** The payslip on screen is being left: its rows are nobody's (rule 3). */
export const forgetOwners = () => putOwners(new Map());

/** The dashed edge of a calendar figure not saved (paycalc-calendar-figures.js says which), and off every other row. @param {Set<string>} cats */
export function edgeRows(cats) { for (const { cat } of HM_PAIRS) _mark(cat, 'roster-unsaved', cats.has(cat)); }

// ── WRITTEN BY THE PAGE ──

/** Write a row, both boxes: the one way the page does (rule 1). @param {string} cat @param {string} h @param {string} m */
function _put(cat, h, m) {
  const { hId, mId } = _row(cat), hours = _box(hId), minutes = _box(mId);
  if (!hours || !minutes) return;
  hours.value = h; minutes.value = m;
}

/** The calendar's figure: the one way a row becomes the calendar's with a figure in it. No hours is a blank, as when the payslip is opened again: a 0 in that
 *  box is one somebody typed. @param {string} cat @param {number} h @param {number} m */
export function fillRow(cat, h, m) { _put(cat, String(h || ''), minutesFieldText(m)); giveRow(cat, 'calendar'); }

/** Nothing, as the calendar has none for it, and it is the calendar's to fill again. A row somebody EMPTIES is theirs (rule 3): never this. @param {string} cat */
export function noneFromCalendar(cat) { _put(cat, '', ''); giveRow(cat, null); }

/** What a payslip holds, or `emptyPeriodData()`. A saved 0 is BLANK, which is what "nothing entered" looks for, unless the member typed it. Whose it is is the
 *  note's to say (`readOwners`). @param {string} cat @param {Record<string, any>} saved */
export function showRow(cat, saved) {
  const { hId, mId, noneId } = _row(cat);
  _put(cat, String(saved[hId] || (saved[noneId] ? '0' : '')), saved[mId] ? minutesFieldText(saved[mId]) : '');
}

/** Saturday's cap. Whose it is stays. @param {string} cat @param {number} hours */
export function capRow(cat, hours) { _put(cat, String(hours), minutesFieldText(0)); }

/** A figure put in as a finger would type it: the member's, saved and priced by the listeners every keystroke meets. @param {string} cat @param {string} h @param {string} m */
export function typeRow(cat, h, m) {
  const { hId } = _row(cat);
  _put(cat, h, m);
  giveRow(cat, null);
  // A NEW FIGURE, even to a keyboard still in its hours, which is as if it had just come there: its half hour is not a 0 typed over somebody's, and minutes set
  // aside from the figure before are not its own.
  if (_at?.cat === cat) enterBox(hId);
  _box(hId)?.dispatchEvent(new Event('input', { bubbles: true }));
}

// ── TYPED BY A FINGER ──

/**
 * THE MINUTES GO WITH THE HOURS: 17h 25m with its hours typed 0, or deleted, left 25 minutes saved and paid, which nobody typed (2 Jan 2027). They come back
 * if that was only the start of another figure ("08", or 17 deleted to type 16): while the keyboard is in the box, and no longer, or a figure typed later
 * would carry minutes nobody can see. Only of a figure that HAD hours, or the calendar's: a 0 typed beside minutes of their own is half an hour, and one over
 * the calendar's half hour is none of it.
 *
 * NEVER KEPT FOR SOMEBODY WHO HAS LOOKED AT ANOTHER APP, which takes the keyboard out of the box: the minutes are blank, where they can see it, and are typed
 * again. Keeping them was tried the same day and let old minutes back beside another figure five different ways.
 *
 * A FIGURE THE PAGE WRITES MEANWHILE IS A NEW ONE, and what was set aside is not its: a tap on the calendar's row leaves the keyboard where it was on a phone.
 * Judged when the next key is pressed, by what stands there and whose it is: a payslip read again can write a row twice, and end where it was.
 *
 * The row whose hours the keyboard is in: whether its figure had hours, the minutes taken off it, the minutes as they were left, and whether anything has
 * been typed there yet, by a finger or as one (`typeRow`).
 * @type {{ cat: string, whole: boolean, off: string|null, left: string, typed: boolean }|null}
 */
let _at = null;
const _noHours = (/** @type {string} */ cat) => /^[\s0.,:]*$/.test(rowText(cat).h);

/** The keyboard has gone into box `id`. @param {string} id */
export function enterBox(id) {
  const cat = HM_PAIRS.find(hm => hm.hId === id)?.cat;
  _at = cat ? { cat, whole: !_noHours(cat), off: null, left: rowText(cat).m, typed: false } : null;
}
/** …and out of it. */
export function leaveBox() { _at = null; }

/** Something was typed in box `id`: its whole row is the member's, and with the "none" tick every row. @param {string} id */
export function typedInBox(id) {
  if (_at && _row(_at.cat).hId === id) {
    const minutes = /** @type {HTMLInputElement} */ (_box(_row(_at.cat).mId));
    if (isCalendars(_at.cat) || (_at.typed && !isTouched(_at.cat)) || minutes.value !== _at.left) Object.assign(_at, { whole: true, off: null });
    if (_at.whole && _noHours(_at.cat)) { _at.off ??= minutes.value; minutes.value = ''; }
    else if (_at.off !== null) { minutes.value = _at.off; _at.off = null; }
    Object.assign(_at, { left: minutes.value, typed: true });
  }
  for (const { cat, hId, mId } of HM_PAIRS) if (id === 'noSpecialCheck' || id === hId || id === mId) giveRow(cat, 'member');
}

/** Minutes past 59 are held at 59. Written only then: a typed "05" stays. @param {string} cat */
export function holdMinutes(cat) {
  const box = _box(_row(cat).mId), typed = parseInt(box?.value ?? '');
  if (box && !isNaN(typed) && clampMinute(typed) !== typed) box.value = String(clampMinute(typed));
}

/** The row's hours box has been left: "7.5" (or "7,5", "7:30") becomes 7 hrs 30 mins, never 7. @param {string} cat @returns {boolean} it did, so it is to be saved */
export function splitRow(cat) {
  const { h, m } = rowText(cat), hm = hoursTextToHM(h);
  if (!hm) {
    // A separator with nothing after it ("8.") was priced and stored as whole hours, so the box is tidied to say so.
    const whole = /^\s*(\d+)[.,:]\s*$/.exec(h);
    // Never as the page is hidden: somebody back from another app types on, and "7." and "5" would make 75.
    if (whole && !document.hidden) _put(cat, whole[1], m);
    return false;
  }
  _put(cat, String(hm.h), hm.m ? minutesFieldText(hm.m) : '');
  const hint = _splitHint(cat, false);
  if (hint) hint.hidden = true;   // the two boxes show it now
  return true;
}

// ── SAID UNDER A ROW ──

/** The live "= 7h 30m" under a row, built on first need. Null where the markup is missing. @param {string} cat @param {boolean} make @returns {HTMLElement|null} */
function _splitHint(cat, make) {
  const col = _box(_row(cat).hId)?.closest('.hhmm-wrap')?.parentElement;
  if (!col) return null;
  let hint = /** @type {HTMLElement|null} */ (col.querySelector('.hhmm-dec-hint'));
  if (!hint && make) {
    hint = document.createElement('div');
    hint.className = 'hhmm-dec-hint';
    hint.setAttribute('aria-hidden', 'true');
    col.appendChild(hint);
  }
  return hint;
}

/** …shown WHILE a decimal is typed, so the split on leaving the box is never a surprise. @param {string} cat */
export function previewSplit(cat) {
  const hm = hoursTextToHM(rowText(cat).h), hint = _splitHint(cat, !!hm);
  if (!hint) return;
  if (hm) hint.textContent = `= ${hm.h}h ${String(hm.m).padStart(2, '0')}m`;
  hint.hidden = !hm;
}

/**
 * Each row's own warnings, on EVERY price: a payslip loaded, cleared or filled over a box that could not be read takes its line down with it. Shown AS IT IS
 * TYPED: no figure passes through an unreadable shape on its way to a readable one. Saturday has its cap's own words (`#satWarn`), and the two are never up
 * together: an unreadable box adds no hours, so the cap cannot hold.
 */
export function paintRowWarnings() {
  for (const { cat, hId, mId } of HM_PAIRS) {
    const { h, m } = rowText(cat), fault = !hoursTextReads(h);
    paintBoxWarning(hId, fault ? HOURS_UNREADABLE : cat === 'sat' ? '' : tooManyHoursWords(h, rowHours(cat)), fault);
    paintBoxWarning(mId, minutesTextReads(m) ? '' : MINUTES_UNREADABLE);
  }
}

// ── THE NOTE ──

/** The key of the note kept beside a payslip. @param {number|string} pNum */
export const snapKey = pNum => `${pcPrefix()}snap_${pNum}`;

/**
 * Note which of the figures just saved are the calendar's. An edit saves every box, the calendar's included (implicit acceptance —
 * paycalc.md). Read back from storage, so a save that failed changes nothing here. @param {number} pNum
 */
export function noteSavedOwners(pNum) {
  const { data } = readSavedPeriod(pNum);
  if (!data) return;
  /** @type {Record<string, any>} */ const note = {};
  for (const { cat, hId, mId } of HM_PAIRS) if (isCalendars(cat)) { note[hId] = data[hId] ?? 0; note[mId] = data[mId] ?? 0; }
  paySet(snapKey(pNum), JSON.stringify(note));   // not kept, only the calendar's mark is lost
}

/**
 * Take the note's word for rows that show what is SAVED: every row as a payslip is opened, or those another window has just saved.
 * @param {number|string} pNum @param {string[]} [cats]
 */
export function readOwners(pNum, cats = HM_PAIRS.map(hm => hm.cat)) {
  /** @type {Record<string, any>} */ let note = {};
  try { note = JSON.parse(lsGet(snapKey(pNum)) || '{}') ?? {}; } catch { /* unreadable: nothing is the calendar's */ }
  for (const { cat, hId, mId } of HM_PAIRS) {
    if (!cats.includes(cat)) continue;
    // AS NUMBERS: a noted 0 is a blank box on a payslip just opened and "00" in a row just filled. A note of 0h 0m is the calendar suggesting nothing.
    const h = Number(note[hId]) || 0, m = Number(note[mId]) || 0, shown = rowText(cat);
    const calendars = (h > 0 || m > 0) && Number(shown.h) === h && Number(shown.m) === m;
    giveRow(cat, calendars ? 'calendar' : !rowHasText(cat) && isTouched(cat) ? 'member' : null);
  }
}
