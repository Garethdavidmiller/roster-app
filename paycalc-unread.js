// @ts-check
/**
 * paycalc-unread.js — a payslip whose saved figures could not be READ: what the page says, what it
 *   withholds, and what it will not let anybody write until a read has worked.
 *
 * Owns: telling "nothing saved" apart from "could not read" for the payslip on screen (`unreadPart`),
 *   the status line's words for it (`UNREAD_LINE`), the note where the estimate would be
 *   (`unreadNote`), and locking the controls that write to the payslip (`paintUnread`).
 * Does NOT own: the reads themselves or when they run (paycalc-app.js → `loadPeriodData`,
 *   paycalc-settings.js → `updateYtdForTaxYear`, paycalc-ytd-card.js → `refreshYtdSrc`), the Try again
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
 *    still writes nothing over the stored figures.
 * 5. TRY AGAIN IS A FRESH LOAD of the payslip, as opening it does: on success the stored figures and the
 *    estimate come back, and the line goes silently (paycalc-save-line.js rule 5).
 *
 * Pure apart from `paintUnread`, which only toggles attributes; tested by paycalc-unread.test.mjs, and
 * on the page by e2e/paycalc-unread.spec.js.
 */

/** The status line while the payslip could not be loaded; Try again sits beside it. */
export const UNREAD_LINE = "⚠ We couldn't load this payslip — try again";

/** @typedef {'entries'|'ytd'} UnreadPart */

/**
 * What of the payslip on screen could not be read, its own entries first — or null when every read
 * worked (rule 1: a read that found NOTHING worked).
 * @param {{ entriesRead: boolean, ytdRead: boolean }} reads
 * @returns {UnreadPart|null}
 */
export function unreadPart({ entriesRead, ytdRead }) {
  if (!entriesRead) return 'entries';
  if (!ytdRead) return 'ytd';
  return null;
}

/**
 * The note where the estimate would be (rule 2), or '' when nothing is unread.
 * @param {UnreadPart|null} part
 * @returns {string}
 */
export function unreadNote(part) {
  if (part === 'entries') return "No estimate until this payslip's saved entries have loaded.";
  if (part === 'ytd') return "No estimate until this tax year's Year to Date figures have loaded.";
  return '';
}

/**
 * Lock, or release, the controls that write to the payslip on screen (rule 4). Releasing leaves the
 * pension box alone: whether it is locked is the pension opt-out's to say, and `loadPeriodData` has
 * just said it (`applyPensionOptOutUI`).
 * @param {UnreadPart|null} part
 * @param {Document} [doc]
 */
export function paintUnread(part, doc = document) {
  const lock = !!part;
  const hours = doc.querySelector('#hoursCard > .card-body');
  if (hours) /** @type {HTMLElement} */ (hours).inert = lock;
  const clear = /** @type {HTMLButtonElement|null} */ (doc.getElementById('clearBtn'));
  if (clear) clear.disabled = lock;
  const pension = /** @type {HTMLInputElement|null} */ (doc.getElementById('pensionAmt'));
  if (pension && lock) pension.disabled = true;
  doc.body?.classList.toggle('payslip-unread', lock);
}
