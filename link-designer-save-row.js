// @ts-check
/**
 * link-designer-save-row.js — the Link Designer's three status lines: the save row's outcome line, the empty state's
 * line while no design is open, and "Last saved by".
 *
 * Owns how each line is painted — its words through `setStatus` (so a leading ✓ is not read out), its voice as a class
 * (`'ok'`, `'err'`, or `''`, the neutral one), the save row's last line as written (`saveRowSays`), and the last-saved
 * WHEN kept as one unbreakable phrase.
 * Does NOT own what is said or when (link-designer-app.js; the sentences are link-designer-action-words.js's), the
 * last-saved label's words (link-designer-design-doc.js → `lastSavedLabel`), or which line a design action uses
 * (`_designActionStatus`, by whether a design is open). The words and voices are pinned by e2e/link-designer.spec.js.
 */

import { setStatus } from './status-text.js';
import { lastSavedLabel } from './link-designer-design-doc.js';

/** The save row's last line, as written — what the coordinator asks before replacing a line only some outcomes may
 *  replace ("✓ Saved" over the queued line, never over one written since). Remembered HERE, not read back from the DOM,
 *  so how `setStatus` paints a line cannot silently change the answer. */
let _saveRowLine = '';

/** The save row's status line: its words (`setStatus`, so a leading ✓ is not read out) and its voice — `'ok'`,
 *  `'err'`, or `''`, the neutral one: under way, queued in this browser, or cleared. The ONE writer of that line.
 *  @param {string} msg @param {'ok'|'err'|''} [kind] */
export function saveRowStatus(msg, kind = '') {
    const status = document.getElementById('linksSaveStatus');
    if (status) { setStatus(status, msg); status.className = 'link-designer-save-status' + (kind ? ' ' + kind : ''); }
    _saveRowLine = status ? msg : '';
}

/** What the save row last said (`saveRowStatus`), `''` when nothing or when there is no row. @returns {string} */
export const saveRowSays = () => _saveRowLine;

/** The empty state's status line, while no design is open, so a refusal there is never silent.
 *  @param {string} msg @param {'ok'|'err'|''} kind */
export function emptyStateStatus(msg, kind) {
    const status = document.getElementById('linksEmptyStatus');
    if (status) { setStatus(status, msg); status.className = 'link-designer-save-status link-designer-empty-status' + (kind ? ' ' + kind : ''); }
}

/**
 * @param {string|null|undefined} updatedBy
 * @param {Date|null} savedTime  from `lastSaveTime` — the reading the masthead pill takes too, so the
 *                          two surfaces cannot state two different save times at once
 */
export function paintLastSaved(updatedBy, savedTime) {
    const el = document.getElementById('linksLastSaved');
    if (!el) return;
    const label = lastSavedLabel(updatedBy, savedTime);
    // The WHEN is one unbreakable phrase: squeezed by the chips, the line broke inside the date.
    const cut = label.indexOf(' · ');
    if (cut < 0) { el.textContent = label; return; }
    const when = document.createElement('span');
    when.className = 'link-designer-last-saved-when';
    when.textContent = label.slice(cut + 3);
    el.replaceChildren(label.slice(0, cut + 3), when);
}
