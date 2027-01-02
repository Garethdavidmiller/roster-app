// @ts-check
/**
 * paycalc-save-line.js — the Pay Calculator's "not saved" line: what it says, what its Retry runs, and who
 * hears it change.
 *
 * Owns: which failure the line is about, the Retry beside it, the SETTING fields storage has not yet kept,
 * when a later save may end the line, the Retry's focus when it hides, and the live region that speaks a
 * change of state — and the status line's words for a payslip (`saveStatusWords`).
 * Does NOT own: the writes themselves, or reading storage (paycalc-payslip-saving.js, which calls in here).
 *
 * One object, so no two code paths can each leave the line half-updated.
 * Tests: test/paycalc-save-line.test.mjs, e2e/paycalc-saving.spec.js.
 *
 * ── THE RULES ──
 *
 * 1. THE WORDS AND THE RETRY ARE ONE FAILURE'S. They change together or not at all: a Clear's Retry under a refused
 *    setting's "⚠ Not saved — try again" would delete the payslip's entries on one tap.
 * 2. A LINE ABOUT THE FORM OUTRANKS A SETTING'S. A setting refused while the form's line stands changes NOTHING on
 *    screen. It is not lost: a form save writes the setting's field too, a Clear deletes the entries, and a fresh load
 *    shows what storage holds. Only a whole-form save can end the form's line truthfully.
 * 3. "SAVED" ONLY FOR WHAT STORAGE KEPT. A setting's line ends only once every setting field refused since it went up
 *    is stored, so a setting write CARRIES the refused fields too (`settingFields`).
 * 4. A HIDDEN RETRY GIVES ITS FOCUS TO THE LINE (`tabindex="-1"`), which reads out what happened, rather than dropping
 *    it to <body> and the top of the page.
 * 5. A CHANGE OF STATE IS SPOKEN, A KEYSTROKE IS NOT. The status line repaints on every typed save, so it carries no
 *    live region; a separate off-screen one speaks when the line goes up, changes its words, or a write ends it. A
 *    payslip loaded afresh ends it silently: that is not a recovery. Where focus moved to the line (rule 4) the region
 *    is emptied, rather than say it twice.
 */

import { setStatus } from './status-text.js';
import { isDataEmpty, hasSavedComparison, HOURS_LABELS } from './paycalc-format.js';

/**
 * The status line's words for a payslip, and the class that colours them. Pure (paycalc-payslip-saving.js → `updateSaveStatus`).
 *   - A failure is said as it stands: what is on screen did not reach storage, so it is never "saved".
 *   - Saved entries that cannot be read say so, never "No entries saved".
 *   - "Entries saved" is ENTERED, by the one test the year so far and the fill use (`isDataEmpty`), so they never
 *     disagree. What is saved but is not an entry is named for what it is: the figures typed from the real payslip, or
 *     a pension more than half a penny off its default (owner decision).
 *   - Calendar figures on screen but not in storage (`unsavedShown`) are counted and kept nowhere, so the line says how
 *     many and how to keep them (owner decision), never "saved" over them. With nothing of the member's saved, that is
 *     Fill from calendar, or typing; with entries saved the button would overwrite them ("Replace …"), so the act named
 *     is a figure's own row, whose tap saves every calendar figure. On a payslip nothing priced they were not "counted"
 *     (`counted`). Where the browser will not save at all (`canSave`) no act can keep them, and the hours card says
 *     why.
 *   - Hours saved here whose record has gone from the calendar since are in the saved entries and not in the £ above: named, with both ways on.
 * @param {{ failure: string|null, saved: { data: any, error: any }|null, defaultPension: number, unsavedShown?: number, gone?: string[],
 *   ownToo?: boolean, counted?: boolean, canSave?: boolean }} a
 *   saved — `parseSavedPeriod`'s answer for what storage holds, null for nothing stored; unsavedShown — how many
 *   calendar figures on screen are not saved; gone — the rows saved that the calendar no longer has; ownToo — are other rows the member's own; counted — the payslip was priced; canSave — the browser saves at all
 * @returns {{ text: string, cls: 'failed'|'corrupt'|'saved'|'unsaved' }}
 */
export function saveStatusWords({ failure, saved, defaultPension, unsavedShown = 0, gone = [], ownToo = false, counted = true, canSave = true }) {
  if (failure) return { text: failure, cls: 'failed' };
  if (saved?.error) return { text: "⚠ Couldn’t read this payslip’s saved entries — anything you type will replace them", cls: 'corrupt' };
  const d = saved?.data;
  const kept = savedWords(d, defaultPension);
  if (unsavedShown > 0 && canSave) {
    const entries = !!d && !isDataEmpty(d);
    return { text: `${kept && !entries ? `${kept}. ` : ''}${unsavedWords(unsavedShown, entries, counted)}`, cls: 'unsaved' };
  }
  if (gone.length) return { text: goneWords(gone, ownToo), cls: 'unsaved' };
  return kept ? { text: kept, cls: 'saved' } : { text: 'No entries saved for this payslip', cls: 'unsaved' };
}

/** Replace takes them off at once, and writes over every row they typed as well, with no undo: then it is not what the line says to do (2 Jan 2027). Nor is a
 *  typed 0, which stays when the shift is put back on the calendar. What is saved next is what is on screen. @param {string[]} gone rows, by HM_PAIRS `cat` @param {boolean} ownToo */
function goneWords(gone, ownToo) {
  const names = gone.map(c => /** @type {Record<string, string>} */ (HOURS_LABELS)[c]), last = names.pop();
  return `✓ Entries saved, but your calendar no longer has the ${names.length ? `${names.join(', ')} and ` : ''}${last} hours.`
    + ` ${ownToo ? 'They come off the next time you change anything here' : 'Select Replace with calendar values to take them off'}, or type them in again to keep them.`;
}

/** What storage keeps for the payslip, named for what it is, or null for nothing.
 *  @param {Record<string, any>|null|undefined} d the saved record's data @param {number} defaultPension @returns {string|null} */
function savedWords(d, defaultPension) {
  if (!d) return null;
  if (!isDataEmpty(d)) return '✓ Entries saved for this payslip';
  if (hasSavedComparison(d)) return '✓ Payslip check saved';
  if (d.pension != null && Math.abs(d.pension - defaultPension) > 0.005) return '✓ Pension saved for this payslip';
  return null;
}

/**
 * The words over `n` calendar figures not saved. @param {number} n
 * @param {boolean} entriesSaved  the payslip has entries of the member's saved
 * @param {boolean} counted  the payslip was priced, so they are in an estimate
 * @returns {string}
 */
function unsavedWords(n, entriesSaved, counted) {
  const one = n === 1, figures = one ? '1 figure' : `${n} figures`;
  if (entriesSaved) {
    return one
      ? '✓ Entries saved, except 1 figure from your calendar — select its row under “From your calendar” to save it'
      : `✓ Entries saved, except ${figures} from your calendar — select any of their rows under “From your calendar” to save them all`;
  }
  return `${figures} from your calendar ${one ? 'is' : 'are'} ${counted ? 'counted but not saved' : 'on this payslip but not saved'} yet.`
    + ` Select Fill from calendar to save ${one ? 'it' : 'them'}, or type your own.`;
}

/**
 * What another tab's write re-reads: 'all', the settings and the payslip on screen; 'settings' alone; or null, for a key
 * the page does not watch (`key` null is another tab's `clear()`).
 * THE SETTINGS ALWAYS: a skipped read leaves this tab pricing on its old tax code and pension tick. THE PAYSLIP NEVER over figures on screen only: under this line's text, behind an
 * open merge question (`asking`), or while anything is unread (Try again reads it).
 * @param {{ key: string|null, watched: string[], unread: boolean, lineText: string|null, asking: boolean }} a
 * @returns {'all'|'settings'|null}
 */
export function settingsReread({ key, watched, unread, lineText, asking }) {
  if (key !== null && !watched.includes(key)) return null;
  return unread || lineText || asking ? 'settings' : 'all';
}

/** @typedef {'form'|'setting'} LineFrom */

/**
 * The page's one "not saved" line.
 * @returns {{
 *   readonly text: string|null,
 *   readonly aboutForm: boolean,
 *   readonly retry: (() => void)|null,
 *   fail: (text: string, opts?: { from?: LineFrom, retry?: (() => void)|null, fields?: string[] }) => void,
 *   settingFields: (fields: string[]) => string[],
 *   settingStored: (fields: string[]) => void,
 *   stored: () => void,
 *   reset: () => void,
 *   paint: (els: { statusEl: HTMLElement|null, retryBtn: HTMLElement|null, liveEl: HTMLElement|null }) => void,
 * }}
 */
export function createSaveLine() {
  /** The line on show, or null. @type {string|null} */ let text = null;
  /** What it is about (rule 2). @type {LineFrom} */ let from = 'form';
  /** What its Retry runs, or null where there is nothing to retry. @type {(() => void)|null} */ let retry = null;
  /** Setting fields refused and not yet stored (rule 3). */
  const refused = new Set();
  /** The text the page last showed, and whether a WRITE ended the line since (rule 5). */
  /** @type {string|null} */ let painted = null;
  let recovered = false;

  /** @param {boolean} byWrite */
  const end = (byWrite) => { text = null; retry = null; from = 'form'; refused.clear(); recovered = byWrite; };

  return {
    get text() { return text; },
    /** Is it up over the payslip's own figures, which are then on screen only? */
    get aboutForm() { return !!text && from === 'form'; },
    get retry() { return retry; },

    /** A write failed: put the line up, unless a form line outranks this setting's (rules 1, 2). */
    fail(t, { from: f = 'form', retry: r = null, fields = [] } = {}) {
      if (text && from === 'form' && f === 'setting') return;
      text = t; from = f; retry = r;
      for (const k of fields) refused.add(k);
    },

    /** What a setting's write must carry: its own fields and every one still refused (rule 3). */
    settingFields: (fields) => [...new Set([...fields, ...refused])],

    /** A setting's write of `fields` read back: it ends only a setting's line, with nothing refused left (rule 3). */
    settingStored(fields) {
      for (const k of fields) refused.delete(k);
      if (text && from === 'setting' && refused.size === 0) end(true);
    },

    /** A write of the whole form, or a clear, landed: whatever the line was about is stored. */
    stored: () => end(true),

    /** The payslip was loaded afresh from storage: the line goes, silently (rule 5). */
    reset: () => end(false),

    /** Show the Retry, move its focus if it hides (rule 4), and speak a change of state (rule 5).
     *  Called AFTER the status line has its words, which are what is spoken. */
    paint({ statusEl, retryBtn, liveEl }) {
      let focusMoved = false;
      if (retryBtn) {
        const hide = !(text && retry);
        if (hide && !retryBtn.hidden && retryBtn.ownerDocument?.activeElement === retryBtn && statusEl) {
          retryBtn.hidden = true;
          statusEl.focus();
          focusMoved = true;
        }
        retryBtn.hidden = hide;
      }
      const changed = text !== painted, byWrite = recovered;
      painted = text; recovered = false;
      if (!changed || !liveEl) return;
      if (focusMoved || (!text && !byWrite)) { liveEl.textContent = ''; return; }
      // Spoken only when the text changes, and the region never holds these words already, so no change goes unheard.
      setStatus(liveEl, statusEl?.textContent ?? '');
    },
  };
}
