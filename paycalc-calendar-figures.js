// @ts-check
/**
 * paycalc-calendar-figures.js — the calendar's figures in the hours boxes: which are NOT SAVED yet, and what a fill
 * tells the member it did to the take-home.
 *
 * Does NOT own whose a figure is, or its gold (paycalc-row-owner.js), the save
 * line's words (paycalc-save-line.js) or the calendar rows (paycalc-roster-hint.js).
 *
 * ── THE RULES ──
 *
 * 1. GOLD IS WHERE A FIGURE CAME FROM; THE DASHED EDGE IS WHETHER IT IS KEPT (owner decision). A box is unsaved when it
 *    is gold, of a row that holds something, and differs from what storage holds for this payslip. Viewing saves nothing (paycalc.md
 *    invariant 11), so the calendar's figures are counted in the £ and kept nowhere: this is how the member can tell.
 * 2. ONE DERIVATION for the paint, the save line's count and the calendar row's "suggested, not saved". Never count
 *    the gold alone: a figure the member filled or saved stays gold.
 * 3. AN EMPTY BOX IS NEVER COUNTED AS A FIGURE, and is never silent either. Where storage still holds one the calendar no longer gives (a
 *    record deleted after a fill), the row is `gone`: the £ above leaves it out while the year so far, the premium and back pay count what is
 *    saved, so the save line names it and the Replace button stays (1 Jan 2027: "✓ Entries saved", every row ticked, and no button).
 *    The next save of the payslip's own entries takes it off, as what is saved is what is on screen (paycalc-payslip-saving.js → `_tickCalendarsNone`).
 * 4. A FIGURE IS A PAIR. The count is of hours-and-minutes pairs, so "2 figures" is two rows; where either box differs,
 *    both take the edge, a blank one too: "8" unsaved beside "00" saved is not a figure, nor is half an hour in one solid box and one dashed.
 * 5. A READ STORAGE REFUSED SAYS NOTHING. It is not "nothing saved": nothing is counted, and the edges stay as the last
 *    read drew them. A DAMAGED record keeps nothing on screen, so every filled gold box is unsaved; the save line's own
 *    warning outranks the count there.
 * 6. THE RECEIPT READS THE RESULT, IT DOES NOT ASSERT IT: the result card's own figure either side of the fill. It says
 *    what changed, never why.
 */

import { HM_PAIRS } from './paycalc-format.js';
import { readSavedPeriod } from './paycalc-migrations.js';
import { isCalendars } from './paycalc-row-owner.js';

/** The dashed edge, on a gold box only. */
const UNSAVED_CLASS = 'roster-unsaved';

/** A box's text as a number, or NaN for text that is not one. @param {string} s */
const _num = (s) => Number(String(s).trim());

/**
 * The calendar figures on screen that storage does not hold (rules 1, 3, 4, 5). Pure.
 * @param {{ boxes: Record<string, { value: string, gold: boolean }|undefined>, saved: { data: any, error?: boolean, unread?: boolean }|null }} a
 *   boxes — each hours box by its id; saved — `readSavedPeriod`'s answer for the payslip on screen
 * @returns {{ ids: string[], cats: string[], gone: string[] }} the boxes to edge, the rows (one per figure) they belong to, and the rows saved but
 *   emptied on screen
 */
export function unsavedCalendarFigures({ boxes, saved }) {
  if (saved?.unread) return { ids: [], cats: [], gone: [] };   // rule 5
  const data = saved && !saved.error ? saved.data : null;
  /** @type {string[]} */ const ids = [];
  /** @type {string[]} */ const cats = [];
  /** @type {string[]} */ const gone = [];
  for (const { cat, hId, mId } of HM_PAIRS) {
    const gold = [hId, mId].filter(id => boxes[id]?.gold), text = (/** @type {string} */ id) => String(boxes[id]?.value ?? '').trim();
    // A blank box of a row that holds something is a 0: compared as one, or an hour saved for a shift that is now half an hour long "matched".
    if (gold.some(text) && gold.some(id => !data || _num(text(id)) !== (Number(data[id]) || 0))) { ids.push(...gold); cats.push(cat); }
    const empty = [hId, mId].every(id => boxes[id] && String(boxes[id]?.value).trim() === '');
    if (empty && data && (Number(data[hId]) > 0 || Number(data[mId]) > 0)) gone.push(cat);
  }
  return { ids, cats, gone };
}

/** The hours boxes as the derivation reads them. @returns {Record<string, { value: string, gold: boolean }|undefined>} */
function _boxesOnScreen() {
  /** @type {Record<string, { value: string, gold: boolean }|undefined>} */ const boxes = {};
  for (const { cat, hId, mId } of HM_PAIRS) {
    for (const id of [hId, mId]) {
      const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
      if (el) boxes[id] = { value: el.value ?? '', gold: isCalendars(cat) };
    }
  }
  return boxes;
}

/**
 * Which rows' figures on screen are the calendar's and not saved, for payslip `pNum` (rule 2), and which are saved and gone from it (rule 3).
 * @param {number} pNum @returns {{ unsaved: Set<string>, gone: string[] }} the HM_PAIRS `cat`s
 */
export function unsavedCalendarCats(pNum) {
  const { cats, gone } = unsavedCalendarFigures({ boxes: _boxesOnScreen(), saved: readSavedPeriod(pNum) });
  return { unsaved: new Set(cats), gone };
}

/**
 * Paint the dashed edge on every unsaved calendar box of payslip `pNum`, and take it off every other. Run at the end of
 * every calculate(), where every path that changes a box or storage ends. @param {number} pNum
 */
export function markUnsavedCalendarFigures(pNum) {
  const saved = readSavedPeriod(pNum);
  if (saved.unread) return;   // rule 5
  const { ids } = unsavedCalendarFigures({ boxes: _boxesOnScreen(), saved });
  const edged = new Set(ids);
  for (const { hId, mId } of HM_PAIRS) {
    for (const id of [hId, mId]) document.getElementById(id)?.classList.toggle(UNSAVED_CLASS, edged.has(id));
  }
}

/** A take-home as the result card shows one ("£3,003.16"), or null. @param {string|null|undefined} s */
const _pounds = (s) => (/^−?£[\d,]+\.\d\d$/.test(String(s ?? '').trim()) ? String(s).trim() : null);

/**
 * What a "Fill from calendar" did, in the hint line's words (rule 6). Pure.
 * @param {{ written: string[], cleared: string[], kept?: string[], loaded: boolean, before: string|null, after: string|null }} a
 *   written / cleared — the rows' names; kept — the rows a pattern-only fill left as the member had them; loaded — the
 *   recorded changes are in; before / after — the take-home either side, as shown
 * @returns {string}
 */
export function fillReceiptWords({ written, cleared, kept = [], loaded, before, after }) {
  // WITHOUT THE RECORDED CHANGES A FILL IS ONLY THE USUAL PATTERN'S, and the receipt says so. Such a fill replaces
  // nothing the member had, and names what it kept.
  const stayed = kept.length ? ` · kept what you had for ${kept.join(' + ')}` : '', again = 'Check your connection, then try again.';
  if (!written.length && !cleared.length) {
    if (loaded) return stayed ? `Nothing was changed: ${stayed.slice(3)}` : 'Nothing to fill — no special-rate shifts on this payslip';
    return stayed ? `Nothing was changed: your recorded shift changes couldn’t be loaded, so what you had for ${kept.join(' + ')} was kept. ${again}`
      : `Your usual pattern has nothing to fill here, and your recorded shift changes couldn’t be loaded. ${again}`;
  }
  const what = written.length > 3 ? `${written.length} categories` : written.join(' + ');
  const gone = cleared.join(' + ');
  const did = (written.length ? `✓ Filled ${what}${cleared.length ? ` + cleared ${gone}` : ''}`
    : `✓ Cleared ${gone} — your calendar shows none`)
    + (loaded ? '' : ' from your usual pattern only — recorded shift changes couldn’t be loaded (check your connection)') + stayed;
  const was = _pounds(before), now = _pounds(after);
  if (!was || !now) return did;
  // Non-breaking inside the £ phrase: a narrow line wraps before "Take-home", after a full stop (a " · " was left hanging).
  return `${did}. Take\u2011home\u00a0${was === now ? `${now}, unchanged` : `${was}\u00a0→\u00a0${now}`}`;
}
