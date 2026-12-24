// @ts-check
/**
 * admin-own-write.js — WHAT A WRITE THIS PAGE MAKES ITSELF DOES TO THE WEEK ON SCREEN.
 *
 * Owns: bringing the week grid into line after one of the page's OWN writes other than the week's save — a Saved
 * Changes or Recorded dates delete, a leave or absence range, a leave-year move, or whatever part of one landed — and
 * the words for a staged change it cleared.
 * Does NOT own: the writes, drawing the week (injected through `initOwnWrite`, so this loads in Node) or a row's
 * states (admin-week-row-state.js).
 *
 * ── WHY ──
 * The week save is CHECKED: each day must still hold the record its ROW was drawn from (`drawnDays`,
 * `commitChecked`). Leave the grid alone after the page's own write and Save refuses the admin's own work: "Someone
 * else has changed …", with advice to reload that discards every staged change.
 *
 * ── THE RULE: ONLY THE DAYS THE WRITE TOUCHED ──
 * Nothing staged: the whole week is redrawn. Something staged: only the rows of the days the write touched are looked
 * at, each against what the day holds NOW, and only a row whose record changed is replaced. Every other row keeps the
 * record it was drawn from, which is what keeps a COLLEAGUE'S change refused. Redrawing the week and putting the
 * staged rows back would put the colleague's record under the staged edit, and the save would write over it.
 *
 * ── A STAGED CHANGE ON A DAY THE WRITE CHANGED IS CLEARED AND NAMED, NEVER SAVED OVER IT ──
 * Saved, it would silently undo what the page has just done. So the day is drawn as it now stands and the card that
 * made the write names it (`clearedDaysLine`). Two consequences:
 *   · a staged REMOVAL whose record the write already removed is redrawn, unnamed: what it asked for has happened;
 *   · clearing a staged row changes the staged rows, so `markChanged` runs: it drops the over-allowance bar's
 *     captured batch, whose "Save anyway" would write the cleared change.
 * A colleague's change ALREADY in the page for a touched day surfaces the same way, and is never written over.
 *
 * Tests: admin-own-write.test.mjs, and through each writer e2e/admin-saves.spec.js ("THE PAGE'S OWN WRITE IS NOT A
 * COLLEAGUE'S").
 */

import { sameOverrideRecord } from './override-compare.js';
import { drawnDays, isStagedRow, readRowDraft } from './admin-week-row-state.js';
import { namedDays } from './admin-period-dates.js';

/** Set by `initOwnWrite`; until then nothing is drawn. */
const _deps = {
    /** @type {(container: HTMLElement, dateStr: string) => void} */ build: () => {},
    /** @type {() => void} */ redraw: () => {},
    /** @type {() => void} */ recount: () => {},
    /** @type {() => boolean} */ holdsWork: () => false,
    /** @type {() => void} */ markChanged: () => {},
};

/**
 * Wire the week grid in, from `initOverrides`.
 * @param {{ build: (container: HTMLElement, dateStr: string) => void, redraw: () => void, recount: () => void,
 *           holdsWork: () => boolean, markChanged: () => void }} deps
 *   `build` draws a week into a container (`buildWeekGridInto`), `redraw` the whole grid, `recount` the Save button
 *     and its bars; `markChanged` says the staged rows changed, as a tap does
 * @returns {void}
 */
export function initOwnWrite(deps) { Object.assign(_deps, deps); }

/**
 * What to do with the row of one day the write touched (pure; header).
 * @param {{ drawn: any, now: any, staged: import('./admin-week-row-state.js').RowDraft|null }} day `drawn`: the
 *   record the row was drawn from, or null; `now`: the day's record now, or null; `staged`: the row's staged change,
 *   or null
 * @returns {'keep'|'redraw'|'clear'} `clear` is `redraw` that also clears a staged change, which is named
 */
export function ownWriteRowAction({ drawn, now, staged }) {
    if (drawn ? sameOverrideRecord(drawn, now) : !now) return 'keep';
    return !staged || (staged.remove && !now) ? 'redraw' : 'clear';
}

/**
 * Bring the week on screen into line with a write this page has just made (header). Call it once the write has landed
 * AND the cache holds its result.
 * @param {Iterable<any>} rows the records the write deleted or wrote; a bare id, or another member's record, touches
 *   nothing on screen
 * @returns {string[]} the days whose staged change was cleared, in date order, for `withClearedDays`
 */
export function syncWeekAfterOwnWrite(rows) {
    const grid   = document.getElementById('weekGrid');
    const member = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value;
    const week   = /** @type {HTMLInputElement|null} */ (document.getElementById('fieldDate'))?.value;
    if (!member || !week) return [];
    // Any work of the admin's (`holdsWork`: a staged change, a ticked day, the bulk bar in use) and only the touched
    // days are redrawn, because a full redraw unticks and resets.
    if (!_deps.holdsWork()) { _deps.redraw(); return []; }
    const dates = new Set([...rows].filter(r => r && typeof r === 'object' && r.memberName === member && r.date).map(r => String(r.date)));
    if (!grid || !dates.size) return [];
    const fresh = document.createElement('div');
    _deps.build(fresh, week);
    const before = drawnDays(grid), after = drawnDays(fresh);
    /** @type {string[]} */ const cleared = [];
    let replaced = 0, stagedGone = false;
    for (const date of dates) {
        const row  = /** @type {HTMLElement|null} */ (grid.querySelector(`.day-row[data-date="${date}"]`));
        const next = /** @type {HTMLElement|null} */ (fresh.querySelector(`.day-row[data-date="${date}"]`));
        if (!row || !next) continue;   // not in the week on screen
        const act = ownWriteRowAction({ drawn: before.get(date) ?? null, now: after.get(date) ?? null, staged: readRowDraft(row) });
        if (act === 'keep') continue;
        if (isStagedRow(row)) stagedGone = true;
        else if (/** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'))?.checked) {
            // A tick on an unstaged row is the manager's choice of the day for Apply: it goes with the day.
            const cb = /** @type {HTMLInputElement|null} */ (next.querySelector('.day-cb'));
            if (cb) { cb.checked = true; if (!next.dataset.type) next.classList.add('selected'); }
        }
        row.replaceWith(next);
        replaced++;
        if (act === 'clear') cleared.push(date);
    }
    if (stagedGone) _deps.markChanged();
    if (replaced) _deps.recount();
    return cleared.sort();
}

/**
 * What the card that made the write says about the days it cleared; '' for none.
 * @param {string[]} dates YYYY-MM-DD, in date order
 * @returns {string}
 */
export function clearedDaysLine(dates) {
    if (!dates.length) return '';
    return dates.length === 1
        ? `Your unsaved change to ${namedDays(dates)} in Change a Shift was cleared, because that day has just changed. Set it again if you still want it.`
        : `Your unsaved changes to ${namedDays(dates)} in Change a Shift were cleared, because those days have just changed. Set them again if you still want them.`;
}

/**
 * `text`, then `clearedDaysLine(dates)` as its next sentence.
 * @param {string} text @param {string[]} dates
 * @returns {string}
 */
export function withClearedDays(text, dates) {
    const line = clearedDaysLine(dates);
    return line ? `${text}${text.endsWith('.') ? '' : '.'} ${line}` : text;
}
