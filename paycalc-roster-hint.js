// @ts-check
/**
 * paycalc-roster-hint.js — Roster-assist hint bar UI for paycalc.html.
 *
 * Owns: when the hint bar shows and its button, the fills ("Fill from calendar", one row, and a period change's
 *   display-only refresh), and the joiner's notice.
 * Does NOT own: whose a row's figure is (paycalc-row-owner.js), how a row is drawn (paycalc-roster-rows.js), period arithmetic (paycalc-periods.js), override cache / suggestion
 *   engine (paycalc-roster-suggestions.js), calculation (paycalc-price-and-paint.js).
 */

import { londonNow } from './date-format.js';
import { currentPeriodNum, periodByNum, viewedPeriod } from './paycalc-periods.js';
import { getLoggedMember, getEffectiveContr } from './paycalc-settings.js';
import { getContr } from './paycalc-grade-setting.js';
import { getRosterSuggestion, getOverridesFetchState, fetchOverridesForPeriod, resetOverrides } from './paycalc-roster-suggestions.js';
import { readSavedPeriod } from './paycalc-migrations.js';
import { giveRow, isCalendars, isTouched } from './paycalc-row-owner.js';
import { fdLong, minutesFieldText } from './paycalc-format.js';
import { proRateDays } from './paycalc-calc.js';
import { hmPair, saysNone } from './paycalc-inputs.js';
import { unsavedCalendarCats, fillReceiptWords } from './paycalc-calendar-figures.js';
import { answerWithin, FETCH_TIMEOUT_MS } from './paycalc-fill-year.js';

import { setStatus } from './status-text.js';
import { MATCHED, renderRosterDayList, showStateBadge, hintRows, estimateHours, rowLook, rowHtml, redrawRows } from './paycalc-roster-rows.js';
// The special-rate categories and their hour/minute field ids: a suggestion or snapshot stores each value under its
// field id. From paycalc-format.js because this module's import chain reaches the gstatic SDK, so Node cannot load it.
import { HM_PAIRS, HOURS_LABELS } from './paycalc-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {import('./paycalc-roster-suggestions.js').RosterSuggestion} RosterSuggestion */
/** @typedef {import('./paycalc-roster-suggestions.js').RosterDay} RosterDay */

const _box = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (document.getElementById(id));

/** Put a calendar figure in a row: the ONE place a figure becomes the calendar's. @param {{ cat: string, hId: string, mId: string }} row @param {number} hVal @param {number} mVal */
function _writePair({ cat, hId, mId }, hVal, mVal) {
  _box(hId).value = String(hVal || '');       // no hours is a blank, as when the payslip is opened again: a 0 in that box is one somebody typed
  _box(mId).value = minutesFieldText(mVal);   // "00", not "0" — display only
  giveRow(cat, 'calendar');
}

/** Empty a row, as the calendar has nothing for it. @param {{ cat: string, hId: string, mId: string }} row */
function _clearPair({ cat, hId, mId }) {
  _box(hId).value = _box(mId).value = '';
  giveRow(cat, null);
}

// ── ROSTER HINT BAR ──

/** Render the roster hint bar for the currently selected period. */
export function updateRosterHint() {
  const card = document.getElementById('rosterHintBar');
  if (!card) return;

  const p = viewedPeriod();
  if (!p) { card.style.display = 'none'; return; }

  const s = _suggestionOrNone(p, getLoggedMember());
  // The one derivation the boxes' dashed edge and the save line's count use too, so the three never disagree.
  const { unsaved, gone } = unsavedCalendarCats(p.num);
  // A "none" answer is drawn only when there is a stale figure for Replace to CLEAR, on screen or saved.
  if (!s || (s.none && !gone.length && ![...CLEARABLE_CATS].some(_hasHours))) { card.style.display = 'none'; return; }

  const state = getOverridesFetchState(p);
  showStateBadge(state);
  const drawn = hintRows(s).map(r => ({ r, look: rowLook(r, estimateHours(s, r.cat), unsaved, enteredMinutes(r.cat), saysNone(r.cat + 'H', r.cat + 'M')) }));
  const rows = document.getElementById('rosterRows');
  if (rows) {
    redrawRows(rows, drawn.map(({ r, look }) => rowHtml(r, look)).join('')
      || (s.none ? '<p class="roster-none-note">Your calendar has no Saturday, Sunday or bank holiday shifts on this payslip.</p>' : ''));
  }
  const hintTextEl = document.getElementById('rosterHintText');
  if (hintTextEl) {
    hintTextEl.textContent = state === 'loaded'
      ? 'Likely special-rate hours only, from your calendar. Check them against what you actually worked.'
      : 'Your usual shift pattern only — the changes recorded on your calendar haven’t loaded yet. Check it against what you actually worked.';
  }
  updateFillButton(p.num, s, state === 'loaded', drawn.length > 0 && drawn.every(({ look }) => look.state === MATCHED), gone.length > 0);

  const daysToggle = document.getElementById('rosterDaysToggle');
  if (daysToggle) daysToggle.style.display = s.days.length ? '' : 'none';
  renderRosterDayList(s.days);
  card.style.display = '';
}

/** The minutes in a category's two boxes, or null when both are blank — by the price's own reader, so text that prices
 *  nothing matches nothing. @param {string} cat */
function enteredMinutes(cat) {
  if (!_hasEntry(cat)) return null;
  const { h, m } = hmPair(cat + 'H', cat + 'M');
  return h * 60 + m;
}

/**
 * Nothing fillable → the button says so and is disabled: an enabled control that no-ops looks broken. But "nothing to
 * fill" is not "nothing to DO". It stays enabled when there is something to CLEAR (a bank holiday taken off the roster
 * leaves a stale 7h), and while the recorded changes have NOT loaded: zero is then the absence of an answer, and the
 * tap retries the fetch.
 * @param {number} pNum @param {RosterSuggestion} s @param {boolean} loaded the recorded changes are in `s`
 * @param {boolean} matched every row carries its ✓, so a tap would change nothing: hidden, any focus going to "Show days".
 * @param {boolean} gone this payslip's saved entries hold hours the calendar no longer has: a tap takes them off
 */
function updateFillButton(pNum, s, loaded, matched, gone) {
  const fillBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('fillFromRosterBtn'));
  if (!fillBtn) return;
  const byId = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (s));   // a figure by its field id
  const inCalendar = (/** @type {string} */ cat) => [cat + 'H', cat + 'M'].some(id => (Number(byId[id]) || 0) > 0);
  const cats = HM_PAIRS.map(hm => hm.cat);
  // Only what a Replace may actually clear, so the button never promises a removal that will not happen. A typed 0 where the calendar has none too is no
  // difference to put right.
  const clearable = gone || [...CLEARABLE_CATS].some(cat => _hasHours(cat) && !inCalendar(cat));
  const nothing = loaded && !cats.some(inCalendar) && !clearable;
  // …and disabled while a tap's own fetch is in flight, whatever refresh runs meanwhile: the in-flight guard would
  // swallow the next tap without a word.
  fillBtn.disabled = nothing || _fillInFlight;
  const held = document.activeElement === fillBtn;
  fillBtn.hidden = loaded && matched && !clearable;
  if (held && fillBtn.hidden) document.getElementById('rosterDaysToggle')?.focus({ preventScroll: true });
  // "Replace" promises to replace the MEMBER'S figures, never the gold boxes the refresh only shows.
  fillBtn.textContent = nothing ? 'Nothing to fill this payslip'
    : _hasMembersOwn(pNum, cats) ? 'Replace with calendar values' : 'Fill from calendar';
}

/**
 * Show (or hide) the notice that a member who started mid-period has their contracted hours pro-rated.
 * @param {Period|null|undefined} p
 */
export function updateJoinerNotice(p) {
  const el = document.getElementById('joinerNotice');
  if (!el || !p) return;
  const member = getLoggedMember();
  if (!member?.startDate || member.startDate <= p.start || member?.noProRate) { el.style.display = 'none'; return; }
  // Before they joined, the £0.00 above is right but looks like a fault.
  if (member.startDate > p.cutoff) {
    el.textContent = `📅 You ${member.startDate > londonNow() ? 'start' : 'started'} on ${fdLong(member.startDate)}, after the dates this payslip covers, so there is nothing to estimate here.`;
    el.style.display = '';
    return;
  }
  // The pay factor's own count — never a second copy of it.
  const { daysEmployed, totalDays } = proRateDays(member.startDate, p.start, p.cutoff);
  // Nothing was scaled (a start the count treats as the whole period), so there is nothing to explain.
  if (daysEmployed >= totalDays) { el.style.display = 'none'; return; }
  const proRated     = getEffectiveContr(p);
  const base         = getContr(p);
  const startFmt     = fdLong(member.startDate);
  el.textContent = `📅 You joined on ${startFmt}. For this period: contracted hours ${proRated} of ${base}, London Allowance and pension contribution scaled to ${daysEmployed} of ${totalDays} days.`;
  el.style.display = '';
}

// ── FILL LOGIC ──

/**
 * Apply a suggestion to the rows. `force` (an explicit Replace) overwrites every row but those in `keep`; without it, only a
 * blank row or the calendar's own is filled: a row is one figure, so a typed 8h beside blank minutes never takes the calendar's 30.
 * It marks whose each row is and SAVES NOTHING (invariant 11): a fill's own save follows, and the note with it.
 * @param {any} s
 * @param {boolean} [force]
 * @param {{ clearZeros?: boolean, keep?: Set<string>|null }} [o] keep — the rows left exactly as they are
 *   (`_rowsToKeep`); clearZeros — the caller asserts the calendar data is COMPLETE
 */
export function _applyRosterSuggestion(s, force = false, { clearZeros = false, keep = null } = {}) {
  // Count what was actually WRITTEN: "✓ Filled" after a tap that wrote nothing reads as a broken button.
  const written = [], cleared = [], kept = [];
  for (const row of HM_PAIRS) {
    const { hId, mId, cat } = row, hVal = s[hId], mVal = s[mId], figure = _hasFigure(hVal, mVal);
    // `kept` names the rows it had a figure for, for the receipt.
    if (keep?.has(cat)) { if (figure) kept.push(cat); continue; }
    if (!_box(hId) || !_box(mId)) continue;
    // A CALENDAR FIGURE THE CALENDAR NO LONGER GIVES. When a record moves CATEGORY, a payslip filled before keeps its
    // old figure, still the calendar's, while the new box fills: the same hours twice. So on COMPLETE data a calendar's row is
    // cleared when its answer for it is now nothing, in ANY category and on the background refresh too. A hand-typed
    // figure is the member's, so CLEARABLE_CATS below still protects it.
    if (clearZeros && !figure && isCalendars(cat)) {
      _clearPair(row);
      cleared.push(cat);
    } else if (figure && (force || isCalendars(cat) || !_hasEntry(cat))) {
      _writePair(row, hVal, mVal);
      written.push(cat);
    } else if (force && !figure && clearZeros && CLEARABLE_CATS.has(cat) && _hasHours(cat)) {
      // Zero is TWO different answers: "the engine knows nothing" (never write: a gold 0 would look like a confirmed
      // none) and "the calendar says NONE" (a shift removed in Admin, whose stale 7h a Replace must take down). Only
      // `clearZeros` says which; it is never set in the base-only state, where the missing record might be exactly
      // the hours on screen.
      _clearPair(row);
      cleared.push(cat);
    }
  }
  return { written, cleared, kept };
}

/** Does the calendar's answer hold a figure for a pair? @param {unknown} hVal @param {unknown} mVal */
const _hasFigure = (hVal, mVal) => (Number(hVal) || 0) > 0 || (Number(mVal) || 0) > 0;

/**
 * The rows an answer that is NOT COMPLETE (cached, failed, refused, late) leaves exactly as they are: the usual pattern
 * cannot know a Saturday was annual leave, so it fills a blank row and replaces nothing. On a look: any row holding a
 * figure (the next keystroke would save whatever stood in its place). On the single Fill: a row holding a figure of the
 * member's own (`_hasMembersOwn`), so a suggestion nothing has saved yet is still written, and saved by the press.
 * @param {number} pNum @param {boolean} [fill] the single Fill, not the background refresh
 * @returns {Set<string>} HM_PAIRS `cat`s
 */
function _rowsToKeep(pNum, fill = false) {
  return new Set(HM_PAIRS.map(hm => hm.cat).filter(cat => _hasEntry(cat) && (!fill || _hasMembersOwn(pNum, [cat]))));
}

/**
 * Categories whose ABSENCE the calendar can actually assert — the only ones an explicit Replace may CLEAR.
 *
 * Saturday, Sunday, bank holiday and Boxing Day are resolved from the ROSTER, so zero is a fact about your week.
 * Overtime, RDW and bank-holiday overtime exist ONLY where a shift change was recorded, so zero means "nothing on
 * record", never "you worked none", and no row on screen warns that a typed figure is at risk. Failing to clear costs a
 * deletion the member can see; clearing wrongly destroys real money quietly.
 */
const CLEARABLE_CATS = new Set(['sat', 'sun', 'bh', 'box']);

/** Every row's two boxes as they stand, to tell what was typed since. @returns {Record<string, string>} by category */
const _rowTexts = () => Object.fromEntries(HM_PAIRS.map(({ cat, hId, mId }) => [cat, [hId, mId].map(id => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '').join('|')]));

/** Is there anything in this category's hours or minutes box? @param {string} cat */
function _hasEntry(cat) {
  const h = /** @type {HTMLInputElement} */ (document.getElementById(cat + 'H'))?.value.trim() ?? '';
  const m = /** @type {HTMLInputElement} */ (document.getElementById(cat + 'M'))?.value.trim() ?? '';
  return h !== '' || m !== '';
}

/** …other than a typed 0? @param {string} cat */
const _hasHours = cat => _hasEntry(cat) && !saysNone(cat + 'H', cat + 'M');

/**
 * Does any of these categories hold a figure of the MEMBER'S — typed, or saved? The calendar's are
 * display-only suggestions, so the boxes alone cannot say. Storage is read ONLY when no box holds a typed figure;
 * emptying the last typed box therefore reads it, so the label is refreshed only after that keystroke's save has landed
 * (paycalc-payslip-saving.js → autosave). A saved period that cannot be read counts as entered: something may be there.
 * @param {number} pNum @param {string[]} cats @returns {boolean}
 */
function _hasMembersOwn(pNum, cats) {
  if (cats.some(cat => _hasEntry(cat) && !isCalendars(cat))) return true;
  const saved = readSavedPeriod(pNum);
  if (saved.error) return true;
  const d = saved.data;
  return !!d && cats.some(cat => (Number(d[cat + 'H']) || 0) > 0 || (Number(d[cat + 'M']) || 0) > 0);
}

/**
 * The calendar's answer, with its NOTHING spelled out. `getRosterSuggestion` returns null when a payslip holds no
 * special-rate day. On COMPLETE data that IS the calendar answering "none", so it becomes zeros a clear can act on, or
 * a bank holiday taken off the roster could never be cleared. On base-only it stays null.
 * @param {Period} p @param {TeamMember|null|undefined} member
 * @returns {RosterSuggestion|null}
 */
function _suggestionOrNone(p, member) {
  const s = getRosterSuggestion(p, member);
  if (s || getOverridesFetchState(p) !== 'loaded') return s;
  return {
    satH: 0, satM: 0, sunH: 0, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0, rdwH: 0, rdwM: 0, boxH: 0, boxM: 0,
    satCount: 0, sunCount: 0, bhCount: 0, bhOtCount: 0, otCount: 0, rdwCount: 0, boxCount: 0,
    satFromOv: false, sunFromOv: false, bhFromOv: false, boxFromOv: false,
    defaulted8h: {}, defaulted7h: {}, days: [], none: true,
  };
}

/**
 * Fill one category from the roster suggestion. It overwrites: a row tap is an explicit act.
 * @param {string} cat - Category key (e.g. 'sat', 'rdw').
 * @param {Function} autosave - Coordinator autosave callback.
 */
export function fillCategoryFromRoster(cat, autosave) {
  const p = viewedPeriod();
  if (!p) return;
  const s = getRosterSuggestion(p, getLoggedMember());
  if (!s) return;
  const pair = HM_PAIRS.find(hm => hm.cat === cat);
  if (!pair) return;
  const byId = /** @type {Record<string, number>} */ (/** @type {unknown} */ (s));   // a figure by its field id
  if (_box(pair.hId) && _box(pair.mId) && byId[pair.hId] != null) _writePair(pair, byId[pair.hId], byId[pair.mId]);
  autosave();
  // Programmatic value changes fire no input listeners, so the row's "→" would not turn to "✓".
  updateRosterHint();
}

/**
 * The background calendar refresh a period change starts. DISPLAY-ONLY (owner decision; invariant 11): the suggestion
 * feeds the live £ but is NOT saved, or merely VIEWING a payslip would count it as "entered" for HPP, the year so far
 * and back pay. Saving needs an explicit act: typing anything, or a Fill.
 * @param {Period} p - the payslip the fetch is for
 * @param {string} memberName
 * @param {{ calculate: () => void, loadWasCorrupt: () => boolean }} coordinator
 *   loadWasCorrupt — the payslip's saved blob was unreadable (paycalc-payslip-saving.js says why): read when the fetch ANSWERS, not when it starts.
 * @returns {Promise<void>}
 */
export function refreshFromCalendarInBackground(p, memberName, { calculate, loadWasCorrupt }) {
  const fetchedPNum = p.num;
  return fetchOverridesForPeriod(p, memberName).then(status => {
    if (status === 'cancelled') return;
    // The member switched period meanwhile: nothing of the old one's lands here.
    if (currentPeriodNum() !== fetchedPNum) return;
    updateRosterHint(); // display-only refresh of the hint bar — always safe
    // Never over a CORRUPT period's blob; "Fill from calendar", an explicit act, can replace it.
    if (loadWasCorrupt()) return;
    const refreshP = periodByNum(fetchedPNum);
    if (!refreshP) return;
    // `_suggestionOrNone`, never the raw answer: its null would leave a stale gold figure (an RDW since deleted in
    // Admin) priced and the card hidden, with nothing on screen to say the calendar disagreed.
    const s = _suggestionOrNone(refreshP, getLoggedMember());
    // clearZeros on the server's complete answer only, so a record that moved category is not counted twice. On any
    // other answer only blank rows are filled (`_rowsToKeep`).
    const complete = status === 'loaded';
    // A row typed in or emptied meanwhile stays as it is, and the rest are filled, or the estimate would depend on who was faster.
    const keep = new Set([...HM_PAIRS.map(hm => hm.cat).filter(isTouched), ...(complete ? [] : _rowsToKeep(fetchedPNum))]);
    if (s) { _applyRosterSuggestion(s, false, { clearZeros: complete, keep }); calculate(); updateRosterHint(); }   // the hint again AFTER the fill
  });
}

/** A tap's own fetch is in flight — a second tap must not start another fill. */
let _fillInFlight = false;

/**
 * "Fill from calendar" / "Replace with calendar values": every category.
 * @param {Function} autosave - Coordinator autosave callback.
 */
export async function fillFromRoster(autosave) {
  if (_fillInFlight) return;
  const pNum = currentPeriodNum();
  const p = periodByNum(pNum);
  if (!p) return;
  const member = getLoggedMember();
  // The tap is an explicit "give me the calendar", so try the recorded changes once more: a base-only fill misses
  // exactly those. A failure, or no answer in FETCH_TIMEOUT_MS (a silent connection would hold the button for ever),
  // falls through to base-only. Every state read here names THIS payslip: the last fetch may be another's.
  /** The rows typed in, or emptied, while the calendar was asked: newer than the tap, so they stay. */ let since = /** @type {string[]} */ ([]);
  if (getOverridesFetchState(p) !== 'loaded' && member?.name) {
    const at = _rowTexts();
    const btn = /** @type {HTMLButtonElement|null} */ (document.getElementById('fillFromRosterBtn'));
    _fillInFlight = true;
    if (btn) btn.disabled = true;
    let res = 'base-only';
    try { res = await answerWithin(fetchOverridesForPeriod(p, member.name), FETCH_TIMEOUT_MS); } catch { /* base-only fallback */ }
    finally { _fillInFlight = false; if (btn) btn.disabled = false; }
    // THE PERIOD MAY HAVE CHANGED UNDER THE AWAIT. The fill writes into whatever form is on screen and saves under
    // currentPeriodNum(), so carrying on would write payslip A's calendar into B as B's hours.
    if (res === 'cancelled' || currentPeriodNum() !== pNum) { updateRosterHint(); return; }
    // No answer in time fills the usual pattern: one landing later would call that "Includes recorded changes".
    if (res === 'timeout') resetOverrides('base-only');
    const now = _rowTexts();
    since = HM_PAIRS.map(hm => hm.cat).filter(cat => now[cat] !== at[cat] && !isCalendars(cat));
  }
  const s = _suggestionOrNone(p, member);
  if (!s) return;
  // Read from the card before and after, never worked out here (paycalc-calendar-figures.js, rule 6).
  const takeHome = () => document.getElementById('netDisplay')?.textContent ?? null;
  const before = takeHome();
  // Clear and replace only when the calendar data is COMPLETE: on the usual pattern alone either could wipe real hours
  // whose recorded changes failed to load, so the member's own figures stay, and the receipt says so.
  const complete = getOverridesFetchState(p) === 'loaded';
  // Hours saved and gone from the calendar: on its complete answer only, like every other clearing.
  const gone = complete ? unsavedCalendarCats(pNum).gone : [];
  const { written, cleared, kept } = _applyRosterSuggestion(s, true,
    { clearZeros: complete, keep: since.length || !complete ? new Set([...since, ...(complete ? [] : _rowsToKeep(pNum, true))]) : null });
  // Emptied on screen already, so the save below is what takes them off: said with the rest.
  cleared.push(...gone.filter(cat => !_hasEntry(cat)));
  // THE CALENDAR'S NONE, CHECKED (as paycalc-fill-year.js writes it): all noughts alone would take the payslip out of the year so far.
  const tick = /** @type {HTMLInputElement|null} */ (document.getElementById('noSpecialCheck'));
  if (tick && complete && s.none && cleared.length && !HM_PAIRS.some(({ cat }) => _hasEntry(cat))) tick.checked = true;
  autosave();
  // On its complete answer every blank row is the calendar's to fill again, but one touched while it was asked: after Clear all seven were the member's, and
  // a row left blank took no shift recorded later.
  if (complete) for (const { cat } of HM_PAIRS) if (!_hasEntry(cat) && !since.includes(cat)) giveRow(cat, null);
  // Row states first: the receipt below replaces the hint's words.
  updateRosterHint();
  const hint = document.getElementById('rosterHintText');
  if (hint) {
    const prev = hint.textContent;
    // The receipt states what HAPPENED and NAMES what was filled: special-rate hours only, so a member expecting the
    // whole timesheet would read a bare "✓ Filled" as broken. No undo is offered, because there is none. The take-home
    // before and after says when a fill of figures already counted moved nothing.
    const said = fillReceiptWords({
      written: written.map(c => HOURS_LABELS[c] ?? c), cleared: cleared.map(c => HOURS_LABELS[c] ?? c),
      kept: kept.map(c => HOURS_LABELS[c] ?? c), loaded: complete, before, after: takeHome(),
    });
    setStatus(hint, said);
    // …and to a screen reader, through its own status region (the paragraph above is not one). Cleared with the
    // receipt, so the next fill is a change, and is announced.
    const live = document.getElementById('rosterFillStatus');
    setStatus(live, said);
    // Put back only while the receipt is still what shows: a payslip changed meanwhile has written its own hint. Eight
    // seconds, because the receipt carries a £ to read.
    setTimeout(() => { if (hint.textContent === said) hint.textContent = prev; if (live) live.textContent = ''; }, 8000);
  }
}
