// @ts-check
/**
 * paycalc-calendar-figures.js — the calendar's figures in the hours boxes: which of them are NOT SAVED yet, and what a
 * fill tells the member it did to the take-home.
 *
 * Owns: the ONE derivation of "a calendar figure not saved" (`unsavedCalendarFigures`, pure; `unsavedCalendarCats`, its
 * read of the page), its dashed paint (`markUnsavedCalendarFigures`, run at the end of every calculate() — paycalc-app.js)
 * and the Fill receipt's words (`fillReceiptWords`).
 * Does NOT own: the gold itself — `.roster-suggested` means "came from your calendar", saved or not, and keeps its own
 * writers (paycalc-roster-hint.js, paycalc-app.js); the save line's words (paycalc-save-line.js → `saveStatusWords`,
 * handed the count); the calendar rows (paycalc-roster-hint.js → `updateRosterHint`, which asks `unsavedCalendarCats`).
 *
 * ── THE RULES ─────────────────────────────────────────────────────────────────────────────────
 *
 * 1. GOLD IS WHERE A FIGURE CAME FROM; THE DASHED EDGE IS WHETHER IT IS KEPT (owner decision). A box is
 *    unsaved when it is gold (`.roster-suggested`), holds something, and differs from what storage holds for this
 *    payslip (`readSavedPeriod`). Viewing a payslip saves nothing (paycalc.md invariant 11), so the background refresh's
 *    figures are counted in the £ and kept nowhere — this is how the member can tell.
 * 2. ONE DERIVATION. The paint, the save line's count and the calendar row's "suggested, not saved" all ask it, so the
 *    three can never disagree. Never count `.roster-suggested` alone: a figure the member filled or saved stays gold.
 * 3. AN EMPTY BOX IS NEVER COUNTED. The stale-RDW clear empties a gold box the calendar no longer gives while storage
 *    still holds the old figure; that box shows nothing, so it is not a figure on screen to keep.
 * 4. A FIGURE IS A PAIR. The count is of hours-and-minutes pairs (one per hours row), so "2 figures" is two rows; only
 *    the box that differs takes the edge.
 * 5. A READ STORAGE REFUSED SAYS NOTHING. A read that failed (`readSavedPeriod`'s `unread`) is not "nothing saved": the
 *    derivation counts nothing then, and the paint leaves the edges as the last read drew them, so a lone refused read
 *    never puts "except N figures" over a payslip whose figures are all kept. A DAMAGED record (read, but unreadable)
 *    keeps nothing on screen, so every gold box with something in it is unsaved; the save line's own warning ("Couldn't
 *    read this payslip's saved entries") outranks the count there (`saveStatusWords`).
 * 6. THE RECEIPT READS THE RESULT, IT DOES NOT ASSERT IT. The take-home before and after a fill are the result card's own
 *    figure, read either side of the fill; it says what changed, never why.
 */

import { HM_PAIRS } from './paycalc-format.js';
import { readSavedPeriod } from './paycalc-migrations.js';

/** The class that draws the dashed edge — on a gold box only. */
const UNSAVED_CLASS = 'roster-unsaved';

/** A box's text as a number, or NaN for text that is not one. @param {string} s */
const _num = (s) => Number(String(s).trim());

/**
 * The calendar figures on screen that storage does not hold (rules 1, 3, 4, 5). Pure.
 * @param {{ boxes: Record<string, { value: string, gold: boolean }|undefined>, saved: { data: any, error?: boolean, unread?: boolean }|null }} a
 *   boxes — each hours box by its id; saved — `readSavedPeriod`'s answer for the payslip on screen
 * @returns {{ ids: string[], cats: string[] }} the boxes to edge, and the rows (one per figure) they belong to
 */
export function unsavedCalendarFigures({ boxes, saved }) {
  if (saved?.unread) return { ids: [], cats: [] };   // rule 5: never a state that could not be read
  const data = saved && !saved.error ? saved.data : null;
  /** @type {string[]} */ const ids = [];
  /** @type {string[]} */ const cats = [];
  for (const { cat, hId, mId } of HM_PAIRS) {
    const mine = [hId, mId].filter(id => {
      const box = boxes[id];
      if (!box?.gold || String(box.value).trim() === '') return false;
      if (!data) return true;
      return _num(box.value) !== (Number(data[id]) || 0);
    });
    if (mine.length) { ids.push(...mine); cats.push(cat); }
  }
  return { ids, cats };
}

/** The hours boxes as the derivation reads them. @returns {Record<string, { value: string, gold: boolean }|undefined>} */
function _boxesOnScreen() {
  /** @type {Record<string, { value: string, gold: boolean }|undefined>} */ const boxes = {};
  for (const { hId, mId } of HM_PAIRS) {
    for (const id of [hId, mId]) {
      const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
      if (el) boxes[id] = { value: el.value ?? '', gold: !!el.classList?.contains?.('roster-suggested') };
    }
  }
  return boxes;
}

/**
 * Which rows' figures on screen are the calendar's and not saved, for payslip `pNum` (rule 2).
 * @param {number} pNum @returns {Set<string>} the HM_PAIRS `cat`s
 */
export function unsavedCalendarCats(pNum) {
  return new Set(unsavedCalendarFigures({ boxes: _boxesOnScreen(), saved: readSavedPeriod(pNum) }).cats);
}

/**
 * Paint the dashed edge on every unsaved calendar box of payslip `pNum`, take it off every other box, and say how
 * many figures are unsaved. Run at the end of every calculate(): every path that changes a box or storage ends there.
 * @param {number} pNum @returns {number} the count, for the save line
 */
export function markUnsavedCalendarFigures(pNum) {
  const saved = readSavedPeriod(pNum);
  if (saved.unread) return 0;   // rule 5: the edges stay as the last read drew them, and the line claims nothing
  const { ids, cats } = unsavedCalendarFigures({ boxes: _boxesOnScreen(), saved });
  const edged = new Set(ids);
  for (const { hId, mId } of HM_PAIRS) {
    for (const id of [hId, mId]) document.getElementById(id)?.classList.toggle(UNSAVED_CLASS, edged.has(id));
  }
  return cats.length;
}

/** A take-home as the result card shows one ("£3,003.16"), or null. @param {string|null|undefined} s */
const _pounds = (s) => (/^−?£[\d,]+\.\d\d$/.test(String(s ?? '').trim()) ? String(s).trim() : null);

/**
 * What a "Fill from calendar" did, in the words the hint line shows for eight seconds (rule 6). Pure.
 * @param {{ written: string[], cleared: string[], kept?: string[], loaded: boolean, before: string|null, after: string|null }} a
 *   written / cleared — the rows' names; kept — the rows a fill from the usual pattern alone left as the member had
 *   them; loaded — the recorded changes are in; before / after — the result card's take-home either side of the
 *   fill, as shown
 * @returns {string}
 */
export function fillReceiptWords({ written, cleared, kept = [], loaded, before, after }) {
  // WITHOUT THE RECORDED CHANGES A FILL IS THE USUAL PATTERN'S, and the receipt says so: "✓ Filled" alone read as the
  // calendar's own answer. Such a fill replaces nothing the member had, and names what it kept.
  const stayed = kept.length ? ` · kept what you had for ${kept.join(' + ')}` : '';
  if (!written.length && !cleared.length) {
    if (loaded) return 'Nothing to fill — no special-rate shifts on this payslip';
    return stayed ? `Nothing replaced — recorded shift changes could not be loaded (check signal)${stayed}`
      : 'Nothing to fill — and recorded shift changes could not be loaded (check signal)';
  }
  const what = written.length > 3 ? `${written.length} categories` : written.join(' + ');
  const gone = cleared.join(' + ');
  const did = (written.length ? `✓ Filled ${what}${cleared.length ? ` + cleared ${gone}` : ''}`
    : `✓ Cleared ${gone} — your calendar shows none`)
    + (loaded ? '' : ` from your usual pattern only — recorded shift changes could not be loaded (check signal)${stayed}`);
  const was = _pounds(before), now = _pounds(after);
  if (!was || !now) return did;
  // Non-breaking inside the £ phrase, so a narrow line wraps before "Take-home", never between its two figures.
  return `${did} · Take\u2011home\u00a0${was === now ? `${now}, unchanged` : `${was}\u00a0→\u00a0${now}`}`;
}
