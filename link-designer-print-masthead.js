// @ts-check
/**
 * link-designer-print-masthead.js — the printed sheet's masthead: which design, which version of it, the staffed window
 * it was drawn to, and when it was printed. Pure: it returns markup, stamped on every print prepare
 * (link-designer-print.js → `createPrintPrep`'s `stamp`).
 *
 * Owns `printMastheadHtml`: the provenance is the SAVED document's and the grid the LIVE one's, so unsaved edits are
 * SAID on the paper ("· includes unsaved changes"), a save still QUEUED in this browser says so instead of naming a saver
 * and a date the server may never hold, a shortlisted proposal says it is built into the app, and a moved
 * window says "(moved)" — read away from the app, a moved window is otherwise invisible. A design that holds MORE lines than
 * the rotation says so on its window line ("28 lines stored: lines … are not shown or counted here"): the screen's
 * over-length notice does not print, because its 52px put the last lines on a second sheet (link audit, 16 Dec 2026).
 * Does NOT own what is open or dirty (link-designer-app.js), the save time's reading (`lastSaveTime`,
 * link-designer-design-header.js — the masthead pill reads it too, so the two cannot disagree), or date and clock words
 * (date-format.js).
 * link-designer.md → Print binds the unsaved-changes line: the sheet goes to the assessing manager under somebody's
 * name. Tested by link-designer-print-masthead.test.mjs.
 */

import { escapeHtml } from './roster-data.js';
import { printedStamp, formatClock, formatDayMonthYear } from './date-format.js';
import { formatWindow, isDefaultWindow } from './link-designer-window.js';
import { ROTATING_LINES } from './link-designer-design.js';

/**
 * The masthead's markup for the design on screen.
 * @param {{ name: string, staffedWindow: any, proposal: { ref: string }|null, savedBy: string|null|undefined,
 *   savedAt: Date|null, dirty: boolean, now: Date, heldLines?: number, queued?: boolean }} o
 *   `proposal` the shortlisted proposal open (null for a design); `savedBy`/`savedAt` the SAVED entry's last save
 *   (`lastSaveTime`); `dirty` the grid holds edits that are not saved; `now` when it is printed; `heldLines` how many
 *   lines the design stores (more than `ROTATING_LINES` for one saved against an older, longer rotation); `queued` the
 *   design's last save is only in this browser's queue (the masthead pill's `queued`)
 * @returns {string}
 */
export function printMastheadHtml({ name, staffedWindow, proposal, savedBy, savedAt, dirty, now, heldLines = 0, queued = false }) {
    // The provenance is the SAVED document's and the grid the LIVE one's, so unsaved edits are SAID on the paper: the
    // sheet goes to the assessing manager under somebody's name.
    const unsaved = dirty ? ' · includes unsaved changes' : '';
    // A QUEUED save is on this device alone (16 Dec 2026): "Last saved by … · <date>" named a version the server may
    // never hold — and if it is refused, the manager holds a sheet of it under a name and a date.
    const saved = proposal ? `Shortlisted proposal ${proposal.ref}, built into the app${unsaved}`
        : queued ? `Saved in this browser only — not yet on the server${unsaved}`
        : savedBy
        ? `Last saved by ${savedBy}${savedAt ? ` · ${formatDayMonthYear(savedAt)}` : ''}${unsaved}`
        : `Not saved yet${unsaved}`;
    // The time too: a design is reprinted repeatedly, and the manager may hold two of them.
    const printed = printedStamp(now, formatClock(now));
    // And the window it was designed to: read away from the app, a moved window is otherwise invisible.
    const win = formatWindow(staffedWindow);
    const moved = isDefaultWindow(staffedWindow) ? '' : ' (moved)';
    // The surplus lines are stored and saved, and neither printed nor counted: the paper says so, in a line it already has.
    const surplus = heldLines > ROTATING_LINES
        ? ` · ${heldLines} lines stored: lines ${ROTATING_LINES + 1}–${heldLines} are not shown or counted here` : '';
    return `<span class="print-design-title">${escapeHtml(name || 'Link design')}</span>` +
        `<span class="print-design-meta">${escapeHtml(saved)} · ${escapeHtml(printed)}</span>` +
        `<span class="print-design-meta">Staffed window: ${escapeHtml(win + moved + surplus)}</span>`;
}
