// @ts-check
/**
 * paycalc-unread.js — a payslip whose saved figures, or the settings it is priced on, could not be
 *   READ: what the page says, what it withholds, and what it will not let anybody write until a read has
 *   worked.
 *
 * Owns: telling "nothing saved" apart from "could not read" for the payslip on screen (`unreadPart`),
 *   the status line's words for it (`unreadLine`), the note where the estimate would be
 *   (`unreadNote`), locking the controls that write to the payslip or the settings (`paintUnread`), and
 *   what a TOTAL says about the saved payslips it had to leave out (`skippedAdvice`).
 * Does NOT own: the reads themselves or when they run (paycalc-app.js → `loadPeriodData`,
 *   paycalc-settings.js → `updateYtdForTaxYear` and `loadSettings`, paycalc-grade-setting.js →
 *   `loadGradeSetting`, paycalc-ytd-card.js → `refreshYtdSrc`), the Try again
 *   (paycalc-save-line.js's Retry, which the coordinator points at a fresh load), or how a withheld
 *   estimate is drawn (paycalc-result-headline.js → `renderUnpricedPayslip`, the same "no figure" state a
 *   payslip with no confirmed rates uses).
 *
 * WHY IT EXISTS (external review of v27.61). Storage refused ONE read of a saved October payslip that
 * held 3 Saturday hours and a £1,750 take-home. `lsGet` answers null for "nothing there" and for
 * "storage would not answer" alike, so the page loaded the EMPTY form: 8 hours from the calendar where
 * the 3 should be, a blank take-home, an estimate priced from them — and, because the status line read
 * storage again a moment later and that read worked, "✓ Entries saved for this payslip" beside it. The
 * stored figures were intact; the screen was a default dressed as the member's own.
 *
 * ── THE RULES ─────────────────────────────────────────────────────────────────────────────────
 *
 * 1. COULD NOT READ IS NOT NOTHING SAVED. Every read that decides what the payslip shows is CHECKED
 *    (`lsGetChecked`); only `ok: false` is unread. A payslip with nothing saved reads `ok: true, null`
 *    and behaves exactly as it always has — calendar suggestions, an estimate, "No entries saved".
 * 2. NO ESTIMATE FROM FIGURES NOBODY READ. While anything the payslip is priced on is unread, no
 *    take-home, tax or year-so-far figure is drawn (paycalc.md invariant 1: a figure not on record is
 *    never guessed) — the result card says why instead.
 * 3. NEVER "SAVED" FOR FIGURES NOT READ. The status line says the payslip could not be loaded, with
 *    Try again beside it; it never says "Entries saved" or "No entries saved" for entries it has not seen.
 * 4. NOTHING WRITES UNTIL A READ HAS WORKED. The hours card is made `inert`, Clear and the payslip's
 *    pension box are disabled, and the Year to Date boxes are disabled — AND every writer refuses on its
 *    own (`_savePeriod`, `persistSetting`, `clearPeriod`, `saveSettings`'s Year to Date figures), so a
 *    path that reaches a writer without a tap (a dispatched event, a setting carried into the payslip)
 *    still writes nothing over the stored figures. Unread SETTINGS lock the Settings card as well, and
 *    `saveSettings` writes nothing at all: each edit there saves every setting, the unread ones included.
 * 5. TRY AGAIN IS A FRESH LOAD of the payslip, as opening it does — and of the settings, where they were
 *    unread: on success the stored figures and the estimate come back, and the line goes silently
 *    (paycalc-save-line.js rule 5).
 *
 * Pure apart from `paintUnread`, which only toggles attributes; tested by paycalc-unread.test.mjs, and
 * on the page by e2e/paycalc-unread.spec.js.
 */

/** The status line while the payslip could not be loaded; Try again sits beside it. */
export const UNREAD_LINE = "⚠ We couldn't load this payslip — try again";
/** The same line while the member's settings could not be loaded. */
export const SETTINGS_UNREAD_LINE = "⚠ We couldn't load your settings — try again";

/** @typedef {'entries'|'ytd'|'settings'} UnreadPart */

/**
 * What of the payslip on screen could not be read, its own entries first — or null when every read
 * worked (rule 1: a read that found NOTHING worked). The settings (paycalc-settings.js → `loadSettings`:
 * tax code, student loan, grade, the pension opt-out) price every payslip, so they are a part too.
 * @param {{ entriesRead: boolean, ytdRead: boolean, settingsRead?: boolean }} reads
 * @returns {UnreadPart|null}
 */
export function unreadPart({ entriesRead, ytdRead, settingsRead = true }) {
  if (!entriesRead) return 'entries';
  if (!ytdRead) return 'ytd';
  if (!settingsRead) return 'settings';
  return null;
}

/**
 * The status line's words for an unread part (rule 3).
 * @param {UnreadPart} part
 * @returns {string}
 */
export function unreadLine(part) {
  return part === 'settings' ? SETTINGS_UNREAD_LINE : UNREAD_LINE;
}

/**
 * The note where the estimate would be (rule 2), or '' when nothing is unread.
 * @param {UnreadPart|null} part
 * @returns {string}
 */
export function unreadNote(part) {
  if (part === 'entries') return "No estimate until this payslip's saved entries have loaded.";
  if (part === 'ytd') return "No estimate until this tax year's Year to Date figures have loaded.";
  if (part === 'settings') return 'No estimate until your settings have loaded.';
  return '';
}

/**
 * What to do about saved payslips a total had to leave out (the year so far, the Holiday Pay Premium,
 * back pay), told apart where the read can say (rule 1): one storage REFUSED needs only opening again
 * — its entries are intact — and only one whose record is DAMAGED needs its hours entered again. Both
 * reach a total as `readSavedPeriod`'s `error`; `unread` marks the refused ones.
 * @param {{ unread: number, damaged: number }} n
 * @param {{ noun?: string, where?: string }} [o]  noun — what the card calls a payslip; where — after it
 * @returns {string} a clause beginning "open …"
 */
export function skippedAdvice({ unread, damaged }, { noun = 'payslip', where = ' above' } = {}) {
  const many = unread + damaged > 1;
  const them = many ? `those ${noun}s` : `that ${noun}`;
  if (!damaged) return `open ${them}${where} to load ${many ? 'them' : 'it'} again`;
  if (!unread) return `open ${them}${where} and enter the hours again`;
  return `open ${them}${where} to load them again, and enter the hours again on any that still can't be read`;
}

/**
 * Lock, or release, the controls that write to the payslip on screen (rule 4) — and, for unread
 * settings, the Settings card, whose every edit saves every setting. Releasing leaves the pension box
 * alone: whether it is locked is the pension opt-out's to say, and `loadPeriodData` has just said it
 * (`applyPensionOptOutUI`).
 * @param {UnreadPart|null} part
 * @param {Document} [doc]
 */
export function paintUnread(part, doc = document) {
  const lock = !!part;
  const hours = doc.querySelector('#hoursCard > .card-body');
  if (hours) /** @type {HTMLElement} */ (hours).inert = lock;
  const settings = doc.getElementById('settingsBody');
  if (settings) settings.inert = part === 'settings';
  const clear = /** @type {HTMLButtonElement|null} */ (doc.getElementById('clearBtn'));
  if (clear) clear.disabled = lock;
  const pension = /** @type {HTMLInputElement|null} */ (doc.getElementById('pensionAmt'));
  if (pension && lock) pension.disabled = true;
  // NOT FADED (css-tokens.md → "opacity on a group is a contrast bug"): the row titles still teach, so
  // they keep their contrast; the status line beside Try again says why nothing on them answers.
}
