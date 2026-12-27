// @ts-check
/**
 * paycalc-unread.js — a payslip whose saved figures, or the settings it is priced on, could not be READ: what
 * the page says, what it withholds, and what it will not let anybody write until a read has worked.
 *
 * Owns: telling "nothing saved" apart from "could not read" (`unreadPart`), the words for it on the status line, where
 * the estimate would be and on the Settings card, locking the controls that write (`paintUnread`), and what a TOTAL
 * says about the saved payslips it had to leave out (`skippedAdvice`).
 * Does NOT own: the reads themselves (each card's module makes its own, CHECKED), the Try again (paycalc-save-line.js's
 * Retry), refusing the writes (paycalc-store.js, the write gate), or how a withheld estimate is drawn
 * (paycalc-result-headline.js → `renderUnpricedPayslip`).
 *
 * WHY: `lsGet` answers null for "nothing there" and for "storage would not answer" alike, so one refused read would
 * load the EMPTY form and price it — a default dressed as the member's own figures.
 *
 * ── THE RULES ──
 *
 * 1. COULD NOT READ IS NOT NOTHING SAVED. Every read that decides what the payslip shows is CHECKED (`lsGetChecked`);
 *    only `ok: false` is unread. Nothing saved reads `ok: true, null`.
 * 2. NO ESTIMATE FROM FIGURES NOBODY READ. While anything the payslip is priced on is unread, no take-home, tax or
 *    year-so-far figure is drawn (paycalc.md invariant 1) — the result card says why instead.
 * 3. NEVER "SAVED" FOR FIGURES NOT READ, nor "No entries saved": the status line says the payslip could not be loaded,
 *    with Try again beside it.
 * 4. NOTHING WRITES UNTIL A READ HAS WORKED. While ANY part is unread, every control whose write the gate would refuse
 *    is `inert` or disabled (`paintUnread`), so no edit is dropped in silence. AND THE WRITE GATE REFUSES
 *    (paycalc-store.js), so a path that reaches a writer without a tap still writes nothing. A writer keeps its own
 *    guard only where that does more than refuse: `_savePeriod`, `persistSetting` and `clearPeriod` keep the unread
 *    line and Try again, `saveSettings` and `confirmSettings` say on the card which part is unread, and the Year to
 *    Date card's two writers skip their work.
 *    THE WHOLE SETTINGS CARD, whatever is unread: each edit there saves every setting, the unread ones included, and
 *    Save patches the payslip's pension from a box that then holds only the period DEFAULT. A refused write is SAID on
 *    the card (`notSavedWhileUnread`).
 *    THE WHOLE YEAR TO DATE CARD: its "From which payslip?" list is still rebuilt for the tax year on screen (another
 *    year's list would store one of THAT year's payslips), and no source is stamped for figures not stored.
 *    THE HOLIDAY PAY PREMIUM CARD: a blank, unread Taxable Pay box would read as £0 and delete the stored premium.
 * 5. TRY AGAIN IS A FRESH LOAD of the payslip, and of the settings where they were unread: on success the line goes
 *    silently (paycalc-save-line.js rule 5). Figures that were under "Not saved" when the page went unread are put back
 *    over it and saved as an edit (paycalc-payslip-saving.js → `_held`).
 *
 * Tests: paycalc-unread.test.mjs, e2e/paycalc-unread.spec.js.
 */

/** The status line's words, one per part that could not be read, with Try again beside it. This one: the payslip. */
export const UNREAD_LINE = "⚠ We couldn’t load this payslip — try again";
/** …the member's settings. */
export const SETTINGS_UNREAD_LINE = "⚠ We couldn’t load your settings — try again";
/** …the Holiday Pay Premium a January payslip carries. */
export const HPP_UNREAD_LINE = "⚠ We couldn’t load this payslip’s Holiday Pay Premium — try again";
/** …the tax year's Pay Rise Back Pay card. */
const BP_UNREAD_LINE = "⚠ We couldn’t load this tax year’s Pay Rise Back Pay — try again";
/** …the tax year's Year to Date figures — never "this payslip", whose entries are fine. */
const YTD_UNREAD_LINE = "⚠ We couldn’t load this tax year’s Year to Date figures — try again";

/** 'hpp' — the premium the payslip on screen carries. calculate() reads it on every run, so a refusal there makes the
 *  page unread whenever it happens, never only at load.
 *  'backpay' — the back-pay card's saved state for the award year on screen (its lump, tick and payslip).
 *  @typedef {'entries'|'ytd'|'settings'|'hpp'|'backpay'} UnreadPart */

/**
 * What of the payslip on screen could not be read, its own entries first — or null when every read worked (a read that
 * found NOTHING worked). The settings price every payslip, so they are a part too.
 * @param {{ entriesRead: boolean, ytdRead: boolean, settingsRead?: boolean }} reads
 * @returns {UnreadPart|null}
 */
export function unreadPart({ entriesRead, ytdRead, settingsRead = true }) {
  if (!entriesRead) return 'entries';
  if (!ytdRead) return 'ytd';
  if (!settingsRead) return 'settings';
  return null;
}

/** The status line's words for an unread part (rule 3). @param {UnreadPart} part @returns {string} */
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
  if (part === 'entries') return "No estimate until this payslip’s saved entries have loaded.";
  if (part === 'ytd') return "No estimate until this tax year’s Year to Date figures have loaded.";
  if (part === 'settings') return 'No estimate until your settings have loaded.';
  if (part === 'hpp') return "No estimate until this payslip’s Holiday Pay Premium has loaded.";
  if (part === 'backpay') return "No estimate until this tax year’s Pay Rise Back Pay has loaded.";
  return '';
}

/**
 * What the Settings card says when a write there is refused because something is unread (rule 4).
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
 * What to do about saved payslips a total had to leave out: one storage REFUSED needs only opening again (its entries
 * are intact); one whose record is DAMAGED needs its hours entered again.
 * @param {{ unread: number, damaged: number }} n
 * @param {{ where?: string }} [o]  where — what follows "that payslip"
 * @returns {string} a clause beginning "open …"
 */
export function skippedAdvice({ unread, damaged }, { where = ' above' } = {}) {
  const many = unread + damaged > 1;
  const them = many ? 'those payslips' : 'that payslip';
  if (!damaged) return `open ${them}${where} to load ${many ? 'them' : 'it'} again`;
  if (!unread) return `open ${them}${where} and enter the hours again`;
  return `open ${them}${where} to load them again, and enter the hours again on any that still can’t be read`;
}

/** The cards made `inert` while anything is unread: their every control writes pay data through the gate. */
export const UNREAD_INERT = ['hppCardBody', 'backPayBody'];
/** Lone controls that write: the money banners' ticks, the year's fill, and the grade prompt's two answers ("Use" saves
 *  every setting). Disabled while anything is unread, released only where this disabled them. */
export const UNREAD_DISABLED = ['hppBannerTick', 'bpBannerTick', 'fillYearBtn', 'gradePromptUse', 'gradePromptKeep'];

/**
 * Lock, or release, every control whose write the gate would refuse — for ANY unread part (rule 4). Releasing leaves
 * the pension box alone (the opt-out's to say: `applyPensionOptOutUI`) and takes down a "Not saved" said while unread.
 * `inert` is set by nothing else, so releasing it is exact; the lone controls are marked (`data-unread-lock`), so
 * releasing re-enables only what this locked, never what another rule had (a fill under way disables its own button).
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
  // The grade prompt repeats a refused save's line, so it goes too.
  const prompt = doc.getElementById('gradePromptDone');
  if (prompt && !lock && NOT_SAVED_WHILE_UNREAD.has(prompt.textContent ?? '')) { prompt.textContent = ''; prompt.hidden = true; }
  // NOT FADED (css-tokens.md → "opacity on a group is a contrast bug"): the row titles still teach.
}
