// @ts-check
/**
 * link-designer-print-masthead.js — the printed sheet's masthead: which design, which version of it, the staffed
 * window it was drawn to, and when it was printed (out of link-designer-app.js on 1 Dec 2026). Pure: it returns
 * markup, and the page stamps it on every print prepare (link-designer-print.js → `createPrintPrep`'s `stamp`).
 *
 * Owns: `printMastheadHtml` — the provenance is the SAVED document's and the grid the LIVE one's, so unsaved edits
 *   are SAID on the paper ("· includes unsaved changes"), a shortlisted proposal says it is built into the app, and a
 *   moved window says "(moved)": read away from the app, a moved window is otherwise invisible.
 * Does NOT own: what is open or whether it is dirty (link-designer-app.js), the save time's reading (`lastSaveTime`,
 *   link-designer-design-header.js — the masthead pill reads it too, so the two cannot disagree), or the date and
 *   clock words (date-format.js).
 * Edit here for: the masthead's lines. link-designer.md → Print binds the unsaved-changes line: the sheet goes to the
 *   assessing manager under somebody's name. Tested by link-designer-print-masthead.test.mjs.
 */

import { escapeHtml } from './roster-data.js';
import { printedStamp, formatClock, formatDayMonthYear } from './date-format.js';
import { formatWindow, isDefaultWindow } from './link-designer-window.js';

/**
 * The masthead's markup for the design on screen.
 * @param {{ name: string, staffedWindow: any, proposal: { ref: string }|null, savedBy: string|null|undefined,
 *   savedAt: Date|null, dirty: boolean, now: Date }} o
 *   `proposal` the shortlisted proposal open (null for a design); `savedBy`/`savedAt` the SAVED entry's last save
 *   (`lastSaveTime`); `dirty` the grid holds edits that are not saved; `now` when it is printed
 * @returns {string}
 */
export function printMastheadHtml({ name, staffedWindow, proposal, savedBy, savedAt, dirty, now }) {
    // The provenance is the SAVED document's and the grid the LIVE one's, so unsaved edits are SAID on the paper: the
    // sheet goes to the assessing manager under somebody's name.
    const unsaved = dirty ? ' · includes unsaved changes' : '';
    const saved = proposal ? `Shortlisted proposal ${proposal.ref}, built into the app${unsaved}` : savedBy
        ? `Last saved by ${savedBy}${savedAt ? ` · ${formatDayMonthYear(savedAt)}` : ''}${unsaved}`
        : `Not saved yet${unsaved}`;
    // The time too: a design is reprinted repeatedly, and the manager may hold two of them.
    const printed = printedStamp(now, formatClock(now));
    // And the window it was designed to: read away from the app, a moved window is otherwise invisible.
    const win = formatWindow(staffedWindow);
    const moved = isDefaultWindow(staffedWindow) ? '' : ' (moved)';
    return `<span class="print-design-title">${escapeHtml(name || 'Link design')}</span>` +
        `<span class="print-design-meta">${escapeHtml(saved)} · ${escapeHtml(printed)}</span>` +
        `<span class="print-design-meta">Staffed window: ${escapeHtml(win + moved)}</span>`;
}
