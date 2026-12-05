// @ts-check
/**
 * paycalc-unread.js — a payslip whose saved figures, or the settings it is priced on, could not be READ: what
 * the page says, what it withholds, and what it will not let anybody write until a read has worked.
 *
 * Owns: telling "nothing saved" apart from "could not read" for the payslip on screen (`unreadPart`), the
 * status line's words for it (`unreadLine`), the note where the estimate would be (`unreadNote`), what a
 * refused Settings write says (`notSavedWhileUnread`), locking the controls that write to the payslip, the
 * settings or the Year to Date card (`paintUnread`), and what a TOTAL says about the saved payslips it had to
 * leave out (`skippedAdvice`).
 * Does NOT own: the reads themselves or when they run (paycalc-app.js → `loadPeriodData` and `calculate`'s
 * January premium, paycalc-settings.js → `updateYtdForTaxYear` and `loadSettings`, paycalc-grade-setting.js →
 * `loadGradeSetting` and `getGradeSetting`, paycalc-ytd-card.js → `refreshYtdSrc`, paycalc-backpay.js →
 * `syncBackPayForViewedYear`), the Try again (paycalc-save-line.js's Retry), refusing the writes
 * (paycalc-store.js, the write gate — rule 4), or how a withheld estimate is drawn
 * (paycalc-result-headline.js → `renderUnpricedPayslip`, the "no figure" state a payslip with no confirmed
 * rates uses).
 *
 * WHY IT EXISTS: `lsGet` answers null for "nothing there" and for "storage would not answer" alike, so one
 * refused read of a saved payslip loaded the EMPTY form — calendar hours where the member's should be, an
 * estimate priced from them, and "✓ Entries saved for this payslip" beside it from a second read that worked.
 * The stored figures were intact; the screen was a default dressed as the member's own.
 *
 * ── THE RULES ─────────────────────────────────────────────────────────────────────────────────
 *
 * 1. COULD NOT READ IS NOT NOTHING SAVED. Every read that decides what the payslip shows is CHECKED
 *    (`lsGetChecked`); only `ok: false` is unread. A payslip with nothing saved reads `ok: true, null` and
 *    behaves exactly as it always has.
 * 2. NO ESTIMATE FROM FIGURES NOBODY READ. While anything the payslip is priced on is unread, no take-home,
 *    tax or year-so-far figure is drawn (paycalc.md invariant 1) — the result card says why instead.
 * 3. NEVER "SAVED" FOR FIGURES NOT READ. The status line says the payslip could not be loaded, with Try again
 *    beside it; never "Entries saved" or "No entries saved" for entries it has not seen.
 * 4. NOTHING WRITES UNTIL A READ HAS WORKED. While ANY part is unread, the hours, Settings, Holiday Pay
 *    Premium and back-pay cards are `inert`, and Clear, the payslip's pension box, the whole Year to Date
 *    card, the two money banners' ticks, the year's "Fill these from your calendar" and the grade prompt's
 *    two answers are disabled — every control whose write the gate would refuse, so no edit is dropped in
 *    silence. AND THE WRITE GATE REFUSES (paycalc-store.js): every write or delete of a member's pay data
 *    goes through it, and it writes nothing while any part is unread (`setUnread`), so a path that reaches a
 *    writer without a tap — or a writer nobody remembered — still writes nothing
 *    (`paycalc-store-parity.test.mjs`). A writer keeps its own guard only where that does more than refuse:
 *    `_savePeriod`, `persistSetting` and `clearPeriod` keep the unread line and Try again, `saveSettings` and
 *    `confirmSettings` say on the card which part is unread, and the Year to Date card's two writers skip
 *    their work. Unread SETTINGS make `saveSettings` write nothing at all: each edit there saves every
 *    setting, the unread ones included.
 *    THE WHOLE SETTINGS CARD, whatever is unread: with only the payslip unread, its pension box held
 *    the period DEFAULT, and Save settings patched that into the payslip — a member's own £200 became
 *    the default. A refused Settings write is SAID on the card (`notSavedWhileUnread`), never silent.
 *    THE WHOLE YEAR TO DATE CARD: its "From which payslip?" list is rebuilt for the tax year on screen
 *    even when the figures could not be read (a list left from another year stored one of THAT year's
 *    payslips as this year's source), and no source is stamped for figures that were not stored.
 *    THE HOLIDAY PAY PREMIUM CARD stores nothing while anything is unread: in "From Year to Date pay"
 *    the blank, unread Taxable Pay box read as £0 and deleted the stored premium.
 * 5. TRY AGAIN IS A FRESH LOAD of the payslip, as opening it does — and of the settings, where they were
 *    unread: on success the figures and the estimate come back, and the line goes silently
 *    (paycalc-save-line.js rule 5).
 *
 * Pure apart from `paintUnread`, which only toggles attributes; tested by paycalc-unread.test.mjs, and on the
 * page by e2e/paycalc-unread.spec.js.
 */

/** The status line while the payslip could not be loaded; Try again sits beside it. */
export const UNREAD_LINE = "⚠ We couldn't load this payslip — try again";
/** The same line while the member's settings could not be loaded. */
export const SETTINGS_UNREAD_LINE = "⚠ We couldn't load your settings — try again";
/** The same line while the Holiday Pay Premium a January payslip carries could not be loaded. */
export const HPP_UNREAD_LINE = "⚠ We couldn't load this payslip's Holiday Pay Premium — try again";
/** The same line while the tax year's Pay Rise Back Pay card could not be loaded. */
const BP_UNREAD_LINE = "⚠ We couldn't load this tax year's Pay Rise Back Pay — try again";
/** The same line while the tax year's Year to Date figures could not be loaded: their own words, never "this
 *  payslip", whose entries are fine (5 Dec 2026). */
const YTD_UNREAD_LINE = "⚠ We couldn't load this tax year's Year to Date figures — try again";

/** 'hpp' — the premium the payslip on screen carries (its confirmed figure, its estimate, and whether
 *  it is ticked into the take-home). calculate() reads it on every run, so a refusal there puts the page
 *  into this state whenever it happens, never only at load.
 *  'backpay' — the back-pay card's saved state for the award year on screen (paycalc-backpay.js →
 *  `syncBackPayForViewedYear`): whether its lump is ticked into the take-home, and on which payslip.
 *  @typedef {'entries'|'ytd'|'settings'|'hpp'|'backpay'} UnreadPart */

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
  return part === 'settings' ? SETTINGS_UNREAD_LINE : part === 'hpp' ? HPP_UNREAD_LINE
    : part === 'backpay' ? BP_UNREAD_LINE : part === 'ytd' ? YTD_UNREAD_LINE : UNREAD_LINE;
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
  if (part === 'hpp') return "No estimate until this payslip's Holiday Pay Premium has loaded.";
  if (part === 'backpay') return "No estimate until this tax year's Pay Rise Back Pay has loaded.";
  return '';
}

/**
 * What the Settings card says when a write there is refused because something is unread (rule 4) —
 * never silence. Try again sits beside the status line, which says what could not be loaded.
 * @param {UnreadPart} part
 * @returns {string}
 */
export function notSavedWhileUnread(part) {
  const what = part === 'settings' ? 'your settings'
    : part === 'hpp' ? 'this payslip’s Holiday Pay Premium'
    : part === 'backpay' ? 'this tax year’s Pay Rise Back Pay'
    : part === 'ytd' ? 'this tax year’s Year to Date figures' : 'this payslip';
  return `⚠ Not saved — ${what} couldn’t be loaded. Select Try again first.`;
}

/** Every line `notSavedWhileUnread` says, so a read that has worked takes its own line down. */
const NOT_SAVED_WHILE_UNREAD = new Set(/** @type {UnreadPart[]} */ (['entries', 'ytd', 'settings', 'hpp', 'backpay']).map(notSavedWhileUnread));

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

/** The cards whose every control writes pay data through the gate: made `inert` while anything is unread. */
export const UNREAD_INERT = ['hppCardBody', 'backPayBody'];
/** Lone controls that do: the money banners' ticks (the back-pay one stands in for the card's own), the
 *  year's fill, and the grade prompt's two answers, which sit outside the Settings card ("Use" saves
 *  every setting) — disabled while anything is unread, released only where this disabled them. */
export const UNREAD_DISABLED = ['hppBannerTick', 'bpBannerTick', 'fillYearBtn', 'gradePromptUse', 'gradePromptKeep'];

/**
 * Lock, or release, the controls that write to the payslip on screen, the Settings card (every edit there
 * saves every setting, and its Save patches the payslip's pension) and the Year to Date card — for ANY unread
 * part (rule 4). Releasing leaves the pension box alone (the pension opt-out's to say, which `loadPeriodData`
 * has just done via `applyPensionOptOutUI`), and takes down a "Not saved" the Settings card said while
 * something was unread.
 *
 * AND EVERY OTHER CONTROL WHOSE WRITE THE GATE WOULD REFUSE, so no edit is dropped in silence. The Holiday
 * Pay Premium and back-pay card bodies are made `inert`, which nothing else sets, so releasing restores them
 * exactly and leaves every `disabled` inside them alone. The money banners' ticks, the year's fill and the
 * grade prompt's two answers are disabled only where they were enabled, and marked (`data-unread-lock`), so
 * releasing re-enables only what this locked — never what another rule had (a fill under way disables its own
 * button).
 * @param {UnreadPart|null} part
 * @param {Document} [doc]
 */
export function paintUnread(part, doc = document) {
  const lock = !!part;
  const hours = doc.querySelector('#hoursCard > .card-body');
  if (hours) /** @type {HTMLElement} */ (hours).inert = lock;
  const settings = doc.getElementById('settingsBody');
  if (settings) settings.inert = lock;
  for (const id of ['clearBtn', 'ytdPay', 'ytdTax', 'ytdSrcSelect']) {
    const el = /** @type {HTMLButtonElement|HTMLInputElement|HTMLSelectElement|null} */ (doc.getElementById(id));
    if (el) el.disabled = lock;
  }
  const pension = /** @type {HTMLInputElement|null} */ (doc.getElementById('pensionAmt'));
  if (pension && lock) pension.disabled = true;
  for (const id of UNREAD_INERT) {
    const el = doc.getElementById(id);
    if (el) el.inert = lock;
  }
  for (const id of UNREAD_DISABLED) {
    const el = /** @type {HTMLButtonElement|HTMLInputElement|null} */ (doc.getElementById(id));
    if (!el) continue;
    if (lock && !el.disabled) { el.disabled = true; el.dataset.unreadLock = '1'; }
    else if (!lock && el.dataset.unreadLock) { el.disabled = false; delete el.dataset.unreadLock; }
  }
  const said = doc.getElementById('settingsSaveFeedback');
  if (said && !lock && NOT_SAVED_WHILE_UNREAD.has(said.textContent ?? '')) said.textContent = '';
  // The grade prompt repeats a refused save's line (paycalc-grade-setting.js → answerGradePrompt): it goes too.
  const prompt = doc.getElementById('gradePromptDone');
  if (prompt && !lock && NOT_SAVED_WHILE_UNREAD.has(prompt.textContent ?? '')) { prompt.textContent = ''; prompt.hidden = true; }
  // NOT FADED (css-tokens.md → "opacity on a group is a contrast bug"): the row titles still teach, so
  // they keep their contrast; the status line beside Try again says why nothing on them answers.
}
