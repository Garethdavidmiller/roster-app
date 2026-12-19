// @ts-check
/**
 * paycalc-save-line.js — the Pay Calculator's "not saved" line: what it says, what its Retry runs, and who
 * hears it change.
 *
 * Owns: which failure the line is about, the Retry beside it, the SETTING fields storage has not yet kept,
 * when a later save may end the line, the Retry's focus when it hides, and the live region that speaks a
 * change of state — and the status line's words for a payslip (`saveStatusWords`).
 * Does NOT own: the writes themselves, or reading storage (paycalc-app.js → `_commit`, `persistSetting`,
 * `clearPeriod`, `updateSaveStatus`, which call in here).
 *
 * One object, so no two code paths can each leave the line half-updated. The e2e half is
 * e2e/paycalc-saving.spec.js; the rules are pinned without a browser by test/paycalc-save-line.test.mjs.
 *
 * ── THE RULES ─────────────────────────────────────────────────────────────────────────────────
 *
 * 1. THE WORDS AND THE RETRY ARE ONE FAILURE'S. The line's text and the Retry beside it change together or
 *    not at all: set apart, a Clear's Retry stayed under a refused setting's words, so "⚠ Not saved — try
 *    again" deleted the payslip's entries on one tap, without the two-tap confirm.
 * 2. A LINE ABOUT THE FORM OUTRANKS A SETTING'S. A setting refused while the form's line stands changes
 *    NOTHING on screen. It is not lost: every way that line can end stores or supersedes it — a form save
 *    writes the whole form, the setting's field with it; a Clear deletes the entries, as asked last; loading
 *    a payslip afresh shows what storage holds. Only a whole-form save can end the form's line truthfully — a
 *    setting writes its own fields and nothing typed.
 * 3. "SAVED" ONLY FOR WHAT STORAGE KEPT. A setting's line is ended by a setting's verified write only once
 *    every setting field refused since the line went up is stored. So a setting write CARRIES the refused
 *    fields too (`settingFields`): the student-loan skip saving after a refused Pension change stores the
 *    Pension change with it, rather than saying "saved" over it.
 * 4. A HIDDEN RETRY GIVES ITS FOCUS TO THE LINE. Retry hides the moment nothing is left to retry; if it held
 *    keyboard focus then, focus goes to the status line (`tabindex="-1"`), which reads out what happened,
 *    rather than dropping to <body> and the top of the page.
 * 5. A CHANGE OF STATE IS SPOKEN, A KEYSTROKE IS NOT. The status line repaints on every typed save, so it
 *    carries no live region. A separate off-screen region speaks only when the line goes up or changes its
 *    words, and when a write ends it ("saved again"). A payslip loaded afresh ends it silently: that is a new
 *    payslip, not a recovery. Where focus moved to the line (rule 4), the move speaks it, and the region is
 *    emptied rather than said twice.
 */

import { setStatus } from './status-text.js';
import { isDataEmpty, hasSavedComparison } from './paycalc-format.js';

/**
 * The status line's words for a payslip, and the class that colours them. Pure — the coordinator
 * reads storage and hands the answer in (paycalc-app.js → `updateSaveStatus`).
 *   - A failure on the line (`createSaveLine().text`) is said as it stands: what is on screen did not
 *     reach storage, so it is never "saved" for the figures storage still holds.
 *   - Saved entries that cannot be read say so, never "No entries saved" — anything typed replaces them.
 *   - "Entries saved" is ENTERED, by the one test the year so far and the fill use (`isDataEmpty`), so
 *     the line and "This tax year so far" never disagree about a payslip. What is saved but is not an entry
 *     is named for what it is: the figures typed from the real payslip (the comparison — they compare the
 *     estimate with the payslip and do not change it), or a pension of the payslip's own (more than half a
 *     penny off its default) beside no entries — saved, and priced on screen, but not "entered" (owner
 *     decision, 18 Dec 2026).
 *   - Figures from the calendar on screen but not in storage (`unsavedShown`, paycalc-calendar-figures.js →
 *     `markUnsavedCalendarFigures`) are counted in the estimate and kept nowhere, so the line says how many and how
 *     to keep them (owner's call 1, 19 Dec 2026), never "saved" over them. With nothing of the member's saved, the
 *     hint card's button reads "Fill from calendar" and typing anything saves them too; with entries saved it reads
 *     "Replace with calendar values", which would overwrite the member's own, so the act named is the figure's own
 *     row, whose tap saves it — and, as any save does, every calendar figure beside it. Figures on a payslip nothing
 *     priced (a grade with no rates, a read refused) were not "counted", and the line says only that they are on the
 *     payslip (`counted`). Where the browser will not save at all (`canSave`, ls.js → `lsAvailable`) no act can keep
 *     them, so the line says what it always said there, and the hours card's warning says why.
 * @param {{ failure: string|null, saved: { data: any, error: any }|null, defaultPension: number, unsavedShown?: number,
 *   counted?: boolean, canSave?: boolean }} a
 *   saved — `parseSavedPeriod`'s answer for what storage holds, null for nothing stored; unsavedShown — how many
 *   calendar figures on screen are not saved; counted — the payslip was priced; canSave — the browser saves at all
 * @returns {{ text: string, cls: 'failed'|'corrupt'|'saved'|'unsaved' }}
 */
export function saveStatusWords({ failure, saved, defaultPension, unsavedShown = 0, counted = true, canSave = true }) {
  if (failure) return { text: failure, cls: 'failed' };
  if (saved?.error) return { text: "⚠ Couldn’t read this payslip’s saved entries — anything you type will replace them", cls: 'corrupt' };
  const d = saved?.data;
  const kept = savedWords(d, defaultPension);
  if (unsavedShown > 0 && canSave) {
    const entries = !!d && !isDataEmpty(d);
    return { text: `${kept && !entries ? `${kept}. ` : ''}${unsavedWords(unsavedShown, entries, counted)}`, cls: 'unsaved' };
  }
  return kept ? { text: kept, cls: 'saved' } : { text: 'No entries saved for this payslip', cls: 'unsaved' };
}

/** What storage keeps for the payslip, named for what it is, or null for nothing (`saveStatusWords`).
 *  @param {Record<string, any>|null|undefined} d the saved record's data @param {number} defaultPension @returns {string|null} */
function savedWords(d, defaultPension) {
  if (!d) return null;
  if (!isDataEmpty(d)) return '✓ Entries saved for this payslip';
  if (hasSavedComparison(d)) return d.actualNet != null ? '✓ Take-home comparison saved' : '✓ Payslip comparison saved';
  if (d.pension != null && Math.abs(d.pension - defaultPension) > 0.005) return '✓ Pension saved for this payslip';
  return null;
}

/**
 * The save line over `n` calendar figures not saved (`saveStatusWords`). @param {number} n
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
  return `${figures} from your calendar ${one ? 'is' : 'are'} ${counted ? 'counted but not saved' : 'on this payslip but not saved'}`
    + ` — Fill from calendar, or type, to save ${one ? 'it' : 'them'}`;
}

/**
 * Does another tab's write re-read the settings and reload the payslip on screen? Only for a key the page
 * watches (a setting, or this year's Year to Date figures or their payslip; `null` is another tab's
 * `clear()`), and NEVER while anything is unread — Try again is then the only read — NOR while this line
 * holds text: the reload re-reads the whole payslip, and a write that failed keeps the typed figures on
 * screen only, so they were thrown away, line and all (5 Dec 2026). paycalc-app.js's `storage` listener asks.
 * @param {{ key: string|null, watched: string[], unread: boolean, lineText: string|null }} a
 * @returns {boolean}
 */
export function settingsReread({ key, watched, unread, lineText }) {
  return (key === null || watched.includes(key)) && !unread && !lineText;
}

/** @typedef {'form'|'setting'} LineFrom */

/**
 * The page's one "not saved" line.
 * @returns {{
 *   readonly text: string|null,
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
  /** Setting fields refused and not yet stored since the line went up (rule 3). */
  const refused = new Set();
  /** The text the page last showed, and whether a WRITE ended the line since (rule 5). */
  /** @type {string|null} */ let painted = null;
  let recovered = false;

  /** @param {boolean} byWrite */
  const end = (byWrite) => { text = null; retry = null; from = 'form'; refused.clear(); recovered = byWrite; };

  return {
    get text() { return text; },
    get retry() { return retry; },

    /** A write failed: put the line up, unless a form line outranks this setting's (rules 1, 2). */
    fail(t, { from: f = 'form', retry: r = null, fields = [] } = {}) {
      if (text && from === 'form' && f === 'setting') return;
      text = t; from = f; retry = r;
      for (const k of fields) refused.add(k);
    },

    /** What a setting's write must carry: its own fields and every one still refused (rule 3). */
    settingFields: (fields) => [...new Set([...fields, ...refused])],

    /** A setting's write of `fields` read back. It ends only a setting's line, and only once nothing
     *  refused is left unstored (rule 3). */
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
      // The region never holds these words already: it is spoken only when the line's text changes, and
      // it holds the last words spoken or nothing — a failure's (which a status line with no failure
      // never shows) or a status line's (which a failure's never is) — so no change goes unheard.
      setStatus(liveEl, statusEl?.textContent ?? '');
    },
  };
}
