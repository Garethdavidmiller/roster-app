// @ts-check
/**
 * paycalc-row-owner.js — whose the figure in each Hours row is: the calendar's, or the member's.
 *
 * Owns: that one fact for each row, the gold that shows it, and the note kept beside a saved payslip so that it can be told again when
 *   the payslip is next opened.
 * Does NOT own: what the calendar says (paycalc-roster-suggestions.js), when a figure is filled or cleared (paycalc-roster-hint.js), or what
 *   is saved (paycalc-payslip-saving.js).
 *
 * WHY ONE RECORD. A calendar figure follows the calendar; a member's never moves. Told wrong, a day taken off the calendar goes on being paid, or
 * hours somebody typed are quietly put back. It was told three ways (the gold on two boxes, a list of the rows typed in, and the note), and where
 * they disagreed it was told wrong (1 Jan 2027, each seen on the page): 8h 30m typed over the calendar's 8h became the calendar's, as one box of
 * the two still matched the note; another window's calendar figure became the member's, and so did one an Undo put back.
 *
 * ── THE RULES ──
 * 1. A ROW IS ONE FIGURE, hours and minutes together, with one owner. Never half of each. So the calendar's figure GOES AS ONE: its 17h 25m with the hours
 *    typed 0, or deleted, left 25 minutes saved and paid, which nobody typed (`typedIn`; 2 Jan 2027).
 * 2. THE GOLD SHOWS THE OWNER AND IS NEVER ASKED FOR IT: nothing else in the app reads or writes the class (paycalc-row-owner.test.mjs).
 * 3. A ROW TYPED IN, EMPTIED OR CLEARED is the member's for the rest of the visit, a blank one too, or a late calendar answer would fill it again:
 *    so through anything read again meanwhile. Left and opened again (`forgetOwners`), a blank row is the calendar's to suggest (v31.39).
 * 4. THE NOTE SPEAKS OF SAVED FIGURES. It is written after a save that landed, and nowhere else but the year's fill, which saves the two together
 *    (paycalc-year-card.js). It is believed of a row only where both its boxes show what it says.
 */

import { lsGet } from './ls.js';
import { paySet } from './paycalc-store.js';
import { pcPrefix, readSavedPeriod } from './paycalc-migrations.js';
import { HM_PAIRS } from './paycalc-format.js';

/** @typedef {'calendar'|'member'|null} RowOwner `null`: as the payslip was opened, a saved figure or a blank */

/** Each row's owner, by its HM_PAIRS `cat`. @type {Map<string, RowOwner>} */
const _owners = new Map();
const _box = (/** @type {string} */ id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id));

/** A row the calendar filled, typed in since in ONE of its boxes: the other box, and its text while that is taken off. @type {Map<string, { id: string, off: string|null }>} */
const _rest = new Map();

/** Say whose a row is now, and show it. @param {string} cat @param {RowOwner} owner */
export function giveRow(cat, owner) {
  _owners.set(cat, owner); _rest.delete(cat);
  for (const { hId, mId } of HM_PAIRS.filter(hm => hm.cat === cat)) for (const id of [hId, mId]) _box(id)?.classList.toggle('roster-suggested', owner === 'calendar');
}

/**
 * One of a row's two boxes was typed in: the row is the member's. Left with no hours (0, or nothing), the calendar's minutes go with them, and come back if
 * that was only the start of another figure ("08", or 17 deleted to type 16). Its 0 hours go the same way once its minutes do.
 * @param {string} id the box
 */
export function typedIn(id) {
  for (const { cat, hId, mId } of HM_PAIRS) {
    if (id !== hId && id !== mId) continue;
    const other = id === hId ? mId : hId, rest = isCalendars(cat) ? { id: other, off: null } : _rest.get(cat);
    giveRow(cat, 'member');
    const box = _box(other);
    if (!box || rest?.id !== other) return;   // both boxes are theirs
    _rest.set(cat, rest);
    const none = /^[\s0.,:]*$/.test(_box(id)?.value ?? '') && (id === hId || !Number(box.value));
    if (none && rest.off === null) { rest.off = box.value; box.value = ''; }
    else if (!none && rest.off !== null) { box.value = rest.off; rest.off = null; }
  }
}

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
    const h = Number(note[hId]) || 0, m = Number(note[mId]) || 0, blank = [hId, mId].every(id => !_box(id)?.value.trim());
    const calendars = (h > 0 || m > 0) && Number(_box(hId)?.value) === h && Number(_box(mId)?.value) === m;
    giveRow(cat, calendars ? 'calendar' : blank && isTouched(cat) ? 'member' : null);
  }
}
